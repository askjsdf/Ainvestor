/**
 * runLifecycle —— 运行生命周期唯一入口（稳定性方案 L0.1）。
 *
 * 解决两类"永久卡死"：
 *  ① 假死：run 抛错却从不发终态事件 → 前端"运行中"永不消失。
 *  ② 真 hang：某个 await 永不 resolve/reject → try/finally 永不执行 → busy 锁永不释放。
 *
 * withRun 四件套：带 TTL 的锁 + run 级 AbortController + 看门狗超时 + 终态事件必达。
 * 关键点：用 Promise.race([fn, aborted]) 收尾——即使 fn 永久 hang，看门狗 abort 也能让
 * race 结算，从而发终态、释放锁（hang 的那条变"僵尸"继续跑，待 L0.2 把 signal 打通后真正中断）。
 */
import { teamConversationId, stageTitle, type ChatMessage } from '@ainvestor/shared';
import { eventHub } from '../events/hub';
import { uid } from '../lib';
import { enterRunCtx } from '../analytics/costctx';
import { track } from '../analytics';

const now = () => new Date().toISOString();

/** 默认单次运行超时（云端 deep research 单阶段足够；一键全流程另给更长值） */
export const DEFAULT_RUN_TIMEOUT_MS = Number(process.env.RUN_TIMEOUT_MS ?? 8 * 60 * 1000);
/** 陈旧锁兜底系数：超过 timeout×该系数仍未释放，视为进程异常残留，强制放行 */
const STALE_FACTOR = 1.5;

export type AbortReason = 'timeout' | 'stopped' | 'error';
export type WithRunResult = 'done' | 'failed' | 'timeout' | 'stopped' | 'busy';

/** 运行被主动/超时中止时抛出的信号，携带原因 */
export class RunAbort extends Error {
  constructor(public reason: AbortReason) {
    super(`run-abort:${reason}`);
    this.name = 'RunAbort';
  }
}

interface LockEntry {
  runId: string;
  kind: string;
  ctrl: AbortController;
  startedAt: number;
  timeoutMs: number;
}

/** 每个 projectId 同时只允许一个运行；带 TTL，进程异常残留会被 isBusy 兜底释放 */
const locks = new Map<string, LockEntry>();

/** 是否有运行占用该项目（自动清理陈旧锁） */
export function isBusy(projectId: string): boolean {
  const e = locks.get(projectId);
  if (!e) return false;
  if (Date.now() - e.startedAt > e.timeoutMs * STALE_FACTOR) {
    // eslint-disable-next-line no-console
    console.warn(`[runLifecycle] 强制释放陈旧锁 project=${projectId} kind=${e.kind} runId=${e.runId}`);
    locks.delete(projectId);
    return false;
  }
  return true;
}

/** 当前运行的 kind（用于旁白/日志），无则 undefined */
export function currentRunKind(projectId: string): string | undefined {
  return locks.get(projectId)?.kind;
}

/** 当前正在运行的项目数（运维看板：实时在跑 / 是否卡了很久） */
export function busySnapshot(): { projectId: string; kind: string; runningMs: number }[] {
  const nowMs = Date.now();
  return [...locks.entries()].map(([projectId, e]) => ({ projectId, kind: e.kind, runningMs: nowMs - e.startedAt }));
}

/**
 * 主动中止某项目正在进行的运行（供「停止」按钮 / 全流程停止用）。
 * 返回 true 表示确有运行被中止。abort 会让 withRun 的 race 结算 → 发终态、释放锁。
 */
export function abortRun(projectId: string, reason: AbortReason = 'stopped'): boolean {
  const e = locks.get(projectId);
  if (!e) return false;
  e.ctrl.abort(new RunAbort(reason));
  return true;
}

async function emitTerminal(projectId: string, kind: string, runId: string, reason: AbortReason, err?: unknown): Promise<void> {
  const title = stageTitle(kind);
  const message =
    reason === 'stopped'
      ? `已停止「${title}」。`
      : reason === 'timeout'
        ? `「${title}」超时未完成，已自动停止，可点重试。`
        : `「${title}」执行失败，可点重试。${err ? `（${String((err as Error)?.message ?? err).slice(0, 80)}）` : ''}`;
  // ① 终态事件：前端据此清掉一切"运行中"指示，重新放开重试/推进入口
  await eventHub.emit({ type: 'run.failed', projectId, runId, kind, reason, message, at: now() });
  // ② 一条系统消息，让用户看到明确结局（stopped 也提示，避免"静默")
  const msg: ChatMessage = {
    id: uid(), projectId, conversationId: teamConversationId(projectId), authorType: 'system', content: message, createdAt: now(),
  };
  await eventHub.emit({ type: 'chat.message', projectId, message: msg, at: now() });
}

/**
 * 包裹一次运行：获取锁 → 起看门狗 → 跑 fn（可用 ctx.signal 支持中断）→ 终态必达 → 释放锁。
 * @returns 'busy' 表示已有运行占用（未执行 fn，调用方自行决定是否提示用户）。
 */
export async function withRun(
  projectId: string,
  kind: string,
  fn: (ctx: { runId: string; signal: AbortSignal }) => Promise<unknown>,
  opts?: { timeoutMs?: number },
): Promise<WithRunResult> {
  if (isBusy(projectId)) return 'busy';

  const runId = `run_${uid()}`;
  const ctrl = new AbortController();
  const timeoutMs = opts?.timeoutMs ?? DEFAULT_RUN_TIMEOUT_MS;
  locks.set(projectId, { runId, kind, ctrl, startedAt: Date.now(), timeoutMs });

  // 把本次运行的中断信号注入异步上下文：run 内的 LLM / 搜索调用据此即时中断（L0.2）
  enterRunCtx(projectId, ctrl.signal);

  const watchdog = setTimeout(() => ctrl.abort(new RunAbort('timeout')), timeoutMs);
  // abort（超时或手动停止）→ reject，用于 race，保证即使 fn 永久 hang 也能收尾
  const aborted = new Promise<never>((_, reject) => {
    if (ctrl.signal.aborted) reject(ctrl.signal.reason ?? new RunAbort('error'));
    else ctrl.signal.addEventListener('abort', () => reject(ctrl.signal.reason ?? new RunAbort('error')), { once: true });
  });

  let result: WithRunResult;
  try {
    await Promise.race([fn({ runId, signal: ctrl.signal }), aborted]);
    result = 'done';
  } catch (err) {
    const reason: AbortReason = err instanceof RunAbort ? err.reason : 'error';
    // eslint-disable-next-line no-console
    if (reason !== 'stopped') console.error(`[runLifecycle] run 终止 project=${projectId} kind=${kind} reason=${reason}:`, err);
    try {
      await emitTerminal(projectId, kind, runId, reason, reason === 'error' ? err : undefined);
    } catch { /* 终态事件本身失败也不再抛，避免二次 unhandled */ }
    result = reason === 'timeout' ? 'timeout' : reason === 'stopped' ? 'stopped' : 'failed';
  } finally {
    clearTimeout(watchdog);
    // 仅当锁仍属于本次 run 才删除（防陈旧锁被顶替后误删新锁）
    const cur = locks.get(projectId);
    if (cur && cur.runId === runId) locks.delete(projectId);
  }
  // 运行结局打点（运维看板：成功率 / 失败率 / 超时率）
  void track('run.finished', { projectId, props: { kind, outcome: result } });
  return result;
}
