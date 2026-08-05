/**
 * orchestrator.ts — 薄层入口。
 * 所有工作流执行委托给 WorkflowRunner；
 * 命令栏由 Director Agent 决策后再委托给 runner；
 * 本文件只做"接收 → 分发 → 广播旁白"三件事。
 */
import { and, eq } from 'drizzle-orm';
import {
  WORKFLOW_DEF_MAP,
  teamConversationId,
  type AgentId,
  type DocumentKind,
  type Intervention,
  type ChatMessage,
  type WorkflowDef,
  type WorkflowStep,
  type OverviewModuleKey,
  DEEP_RESEARCH_STAGE_AGENT,
  PIPELINE_STAGE_MAP,
  PIPELINE_STAGE_IDS,
  DUE_DILIGENCE_SUBSTEPS,
  isDeepResearchStage,
  isDueDiligenceStage,
  normalizeStageId,
  stageIndex,
  stageTitle,
} from '@ainvestor/shared';
import { createModel, directorPlan, directorKeywordFallback, decideAgentAction, runAgentChat, generateFactCard, type ComposedStep, type DirectorPlan, type AgentAction } from '@ainvestor/agents';
import { eventHub } from '../events/hub';
import { db, schema } from '../db';
import { config } from '../config';
import { uid } from '../lib';
import { wrapModelForCost, withFallback } from '../analytics/modelCost';
import { enterProjectCtx } from '../analytics/costctx';
import { WorkflowRunner, type RunnerOpts } from './runner';
import { ensureTeamConversation, ensurePrivateConversation, getConversation } from './conversations';
import { buildProjectContext, loadSourcesText, loadRefsText, loadProjectRow } from './context';
import { capToTokens } from './tokens';
import { runBackgroundCheck, refreshOverviewModules } from './overview';
import { advanceStage, gotoStage, stageGateReason, setStageCursor, stageHasArtifact } from './pipeline';
import { startResearchPlan, runResearchReport, runResearchReportAuto, getPendingResearch, startDueDiligencePlan, confirmDueDiligence, runDueDiligenceAuto } from './research';
import { withRun, isBusy, abortRun } from './runLifecycle';
import type { ResearchPlan } from '@ainvestor/agents';
import { NEXT_ACTION_MEMO_OBJECTIVE, NEXT_ACTION_MEMO_INSTRUCTION } from '@ainvestor/agents';

/** gen_memo 阶段用「投资待办事项」模板覆盖 objective/writeInstruction；其余阶段只给 title。 */
function stageOverrides(stageId: string, title?: string): { title?: string; objective?: string; writeInstruction?: string } {
  if (stageId === 'gen_memo') {
    return { title, objective: NEXT_ACTION_MEMO_OBJECTIVE, writeInstruction: NEXT_ACTION_MEMO_INSTRUCTION };
  }
  return { title };
}

// ─── 初始化 & 热切换 ───────────────────────────────────────────────────────────

const DEFAULT_LOCAL_BASE_URL = 'http://127.0.0.1:1234/v1';

function isLocalBase(baseURL: string, provider: string): boolean {
  const url = baseURL || (provider === 'lm-studio' ? DEFAULT_LOCAL_BASE_URL : '');
  return provider === 'lm-studio' || /localhost|127\.0\.0\.1|0\.0\.0\.0/.test(url);
}

function makeOpts(baseURL: string, provider: string): RunnerOpts {
  const isLocal = isLocalBase(baseURL, provider);
  return {
    parallel: true, // 允许所有模型并行调用（尽调已改为顺序执行，此配置影响其他工作流）
    maxParallel: isLocal ? 1 : 10, // 本地模型建议串行，避免排队超时
    maxTokens: isLocal ? 8000 : 22000, // 本地模型输出上限先设 8000，减少单轮生成长度与单次阻塞时间
  };
}

/** 备用模型是否可用（配了 provider+apiKey+model） */
const fb = config.llmFallback;
const fallbackReady = !!(fb.apiKey && fb.provider && fb.model);

/** 构建模型：主模型 → 备用兜底（L2.1）→ 成本/运行信号包装。 */
function buildModel(primaryCfg: { provider: string; model: string; apiKey: string; baseURL: string; timeoutMs?: number }) {
  const primary = createModel(primaryCfg);
  const fallback = fallbackReady ? createModel(fb) : null;
  return wrapModelForCost(withFallback(primary, fallback));
}

let _model = buildModel(config.llm);
let _runner = new WorkflowRunner(_model, makeOpts(config.llm.baseURL, config.llm.provider));
// eslint-disable-next-line no-console
console.log(
  `[orchestrator] LLM = ${_model ? config.llm.provider + ':' + config.llm.model : 'MOCK(无 LLM)'}` +
    (fallbackReady ? ` | 备用 = ${fb.provider}:${fb.model}` : ' | 无备用模型'),
);

/** 运行时热切换模型（设置页保存后立即生效，无需重启）。备用模型仍取自环境配置。 */
export function reloadModel(cfg: { provider: string; model: string; apiKey: string; baseURL: string }) {
  const opts = makeOpts(cfg.baseURL, cfg.provider);
  _model = buildModel(cfg);
  _runner = new WorkflowRunner(_model, opts);
  // eslint-disable-next-line no-console
  console.log(`[orchestrator] 模型已切换 → ${cfg.provider}:${cfg.model}${fallbackReady ? ` | 备用 ${fb.provider}:${fb.model}` : ''} | local=${!opts.parallel} maxTokens=${opts.maxTokens}`);
}

// 并发锁 / 运行生命周期统一由 runLifecycle 提供（isBusy / withRun / abortRun）。

// ─── 工具函数 ──────────────────────────────────────────────────────────────────

const now = () => new Date().toISOString();

/** 发一条团队系统消息（流程闸拦截/提示用） */
async function emitSystemMsg(projectId: string, content: string) {
  const msg: ChatMessage = { id: uid(), projectId, conversationId: teamConversationId(projectId), authorType: 'system', content, createdAt: now() };
  await eventHub.emit({ type: 'chat.message', projectId, message: msg, at: now() });
}

/** 某 agent 在指定会话里"流式发言"（伪流式：整段生成后切片下发） */
async function streamAgentMessage(
  projectId: string,
  conversationId: string,
  agentId: AgentId,
  text: string,
) {
  const msg: ChatMessage = {
    id: uid(), projectId, conversationId, authorType: 'agent', agentId,
    content: '', streaming: true, createdAt: now(),
  };
  await eventHub.emit({ type: 'chat.message', projectId, message: msg, at: now() });
  await eventHub.emit({ type: 'agent.status', projectId, agentId, status: 'speaking', latestOutput: '回应中…', conversationId, at: now() });

  for (let i = 0; i < text.length; i += 8) {
    await eventHub.emit({
      type: 'agent.token', projectId, agentId,
      targetId: msg.id, target: 'chat', conversationId, delta: text.slice(i, i + 8), at: now(),
    });
    await new Promise((r) => setTimeout(r, 25));
  }
  await eventHub.emit({ type: 'chat.message', projectId, message: { ...msg, content: text, streaming: false }, at: now() });
  await eventHub.emit({ type: 'agent.status', projectId, agentId, status: 'idle', latestOutput: '团队就绪', conversationId, at: now() });
}

// ─── 对外 API ──────────────────────────────────────────────────────────────────

/** 右侧按钮触发固定工作流 */
export async function runWorkflow(projectId: string, workflowId: string): Promise<void> {
  enterProjectCtx(projectId); // 成本归因：本流程内 LLM/搜索归到该项目
  if (isBusy(projectId)) {
    const msg: ChatMessage = { id: uid(), projectId, conversationId: teamConversationId(projectId), authorType: 'system', content: 'AInvestor正在处理上一项任务，请稍候…', createdAt: now() };
    await eventHub.emit({ type: 'chat.message', projectId, message: msg, at: now() });
    return;
  }
  // 固定流程闸：只能执行「当前阶段」的工作流（防 AI/误操作提前跑后续阶段）
  const proj = await loadProjectRow(projectId);
  const currentStage = normalizeStageId(proj?.currentStage);
  const reason = stageGateReason(workflowId, currentStage);
  if (reason) {
    await emitSystemMsg(projectId, reason);
    return;
  }
  if (!_model) return;
  const model = _model;

  // 背景调查：不走常规报告流程，直接跑总览编排（fan-out 模块 agent）
  if (workflowId === 'background_check') {
    await withRun(projectId, 'background_check', () => runBackgroundCheck(projectId, model));
    return;
  }
  // 深度尽调（合并阶段）：一次性为 5 位专家出计划 → 推「5 Tab 计划卡」等用户确认，不直接跑
  if (isDueDiligenceStage(workflowId)) {
    await withRun(projectId, workflowId, () => startDueDiligencePlan(projectId, model));
    return;
  }
  // Deep research 报告阶段：先出研究计划卡（等用户确认后再执行），不直接跑
  if (isDeepResearchStage(workflowId)) {
    const agentId = DEEP_RESEARCH_STAGE_AGENT[workflowId];
    const stage = PIPELINE_STAGE_MAP[workflowId];
    await withRun(projectId, workflowId, () =>
      startResearchPlan(projectId, model, agentId, { overrides: stageOverrides(workflowId, stage?.title), kind: stage?.kind }),
    );
    return;
  }
  const def = WORKFLOW_DEF_MAP[workflowId];
  if (!def) return;
  await withRun(projectId, workflowId, () => _runner.run(def, projectId));
}

/** 单模块重试（前端重试按钮） */
export async function retryOverviewModule(projectId: string, key: OverviewModuleKey): Promise<void> {
  if (!_model) return;
  await refreshOverviewModules(projectId, _model, [key]);
}

/** 用户「进入下一步」：游标前进（有任务在跑时不动） */
export async function advanceProjectStage(projectId: string): Promise<void> {
  if (isBusy(projectId)) return;
  await advanceStage(projectId);
}

/** 用户「回到此阶段」：游标后退（有任务在跑时不动） */
export async function gotoProjectStage(projectId: string, target: string): Promise<void> {
  if (isBusy(projectId)) return;
  await gotoStage(projectId, target);
}

/** 计划卡「开始研究」：合并 pending 上下文 + 前端回传的（可编辑）计划，执行 deep research */
export async function confirmResearch(projectId: string, plan: ResearchPlan): Promise<void> {
  if (!_model || isBusy(projectId)) return;
  const model = _model;
  const pending = getPendingResearch(projectId);
  if (!pending) {
    await emitSystemMsg(projectId, '研究计划已过期（可能服务重启），请重新点击开始。');
    return;
  }
  const convId = pending.conversationId ?? teamConversationId(projectId);
  // 确认后把研究计划作为一条（只读）消息留存在对话历史里
  const title = pending.overrides?.title ?? stageTitle('');
  const planMd = `**📋 研究计划已确认${title ? ` · ${title}` : ''}**\n${plan.steps
    .map((s, i) => `${i + 1}. ${s.dimension ? `**${s.dimension}**：` : ''}${s.question}`)
    .join('\n')}`;
  await eventHub.emit({
    type: 'chat.message', projectId,
    message: { id: uid(), projectId, conversationId: convId, authorType: 'agent', agentId: pending.agentId, content: planMd, createdAt: now() },
    at: now(),
  });
  await withRun(projectId, pending.agentId, () =>
    runResearchReport(projectId, model, {
      agentId: pending.agentId, plan, overrides: pending.overrides, kind: pending.kind,
      lineageId: pending.lineageId, conversationId: pending.conversationId,
    }),
  );
}

/** 计划卡「重新规划」：带用户调整意见重出计划卡（专家/上下文取自 pending） */
export async function replanResearch(projectId: string, note?: string): Promise<void> {
  if (!_model || isBusy(projectId)) return;
  const model = _model;
  const pending = getPendingResearch(projectId);
  if (!pending) return;
  await withRun(projectId, pending.agentId, () =>
    startResearchPlan(projectId, model, pending.agentId, {
      overrides: pending.overrides, kind: pending.kind, lineageId: pending.lineageId, conversationId: pending.conversationId, note,
    }),
  );
}


// ─── 深度尽调（合并阶段）─────────────────────────────────────────────────────

/** 「5 Tab 计划卡」确认：按用户确认的 5 份计划顺序执行尽调 */
export async function confirmDueDiligenceRun(
  projectId: string,
  confirmed: { agentId: AgentId; plan: ResearchPlan }[],
): Promise<void> {
  if (!_model || isBusy(projectId)) return;
  const model = _model;
  await withRun(projectId, 'due_diligence', () => confirmDueDiligence(projectId, model, confirmed), { timeoutMs: DUE_DILIGENCE_TIMEOUT_MS });
}

/** 「5 Tab 计划卡」重新规划：带调整意见重出 5 份计划 */
export async function replanDueDiligence(projectId: string, note?: string): Promise<void> {
  if (!_model || isBusy(projectId)) return;
  const model = _model;
  await withRun(projectId, 'due_diligence', () => startDueDiligencePlan(projectId, model, { note }));
}

/** 单独重做某一位尽调专家：复用单阶段计划卡流程（续版本） */
export async function redoDueDiligenceExpert(projectId: string, agentId: AgentId): Promise<void> {
  if (!_model || isBusy(projectId)) return;
  const model = _model;
  const sub = DUE_DILIGENCE_SUBSTEPS.find((s) => s.agentId === agentId);
  if (!sub) return;
  const [prev] = await db
    .select({ lineageId: schema.reports.lineageId })
    .from(schema.reports)
    .where(
      and(
        eq(schema.reports.projectId, projectId),
        eq(schema.reports.agentId, agentId),
        eq(schema.reports.isLatest, true),
        eq(schema.reports.status, 'ready'),
      ),
    )
    .limit(1);
  await withRun(projectId, agentId, () =>
    startResearchPlan(projectId, model, agentId, { overrides: { title: sub.title }, lineageId: prev?.lineageId ?? undefined }),
  );
}

/**
 * 「仅重新生成本阶段报告」(option B)：就地重跑该阶段、续版本（复用 lineageId），
 * 不回退游标、不影响下游报告，也不走计划卡（一键重出）。
 */
export async function redoStage(projectId: string, stageId: string): Promise<void> {
  if (!_model || isBusy(projectId)) return;
  const model = _model;
  const stage = normalizeStageId(stageId);

  const latestLineage = async (agentId: AgentId, kind: DocumentKind = 'report'): Promise<string | undefined> => {
    const [prev] = await db
      .select({ lineageId: schema.reports.lineageId })
      .from(schema.reports)
      .where(and(
        eq(schema.reports.projectId, projectId),
        eq(schema.reports.agentId, agentId),
        eq(schema.reports.kind, kind),
        eq(schema.reports.isLatest, true),
        eq(schema.reports.status, 'ready'),
      ))
      .limit(1);
    return prev?.lineageId ?? undefined;
  };

  await withRun(projectId, stage, async () => {
    if (stage === 'background_check') {
      await runBackgroundCheck(projectId, model); // 背调重跑：整体刷新总览（各模块自带版本）
    } else if (isDueDiligenceStage(stage)) {
      // 尽调合并阶段：5 位专家逐个就地重出、各自续版本
      for (const sub of DUE_DILIGENCE_SUBSTEPS) {
        const lineageId = await latestLineage(sub.agentId);
        await runResearchReportAuto(projectId, model, sub.agentId, { overrides: { title: sub.title }, lineageId });
      }
    } else if (isDeepResearchStage(stage)) {
      const def = PIPELINE_STAGE_MAP[stage];
      const agentId = DEEP_RESEARCH_STAGE_AGENT[stage];
      const kind = (def?.kind ?? 'report') as DocumentKind;
      const lineageId = await latestLineage(agentId, kind);
      await runResearchReportAuto(projectId, model, agentId, { overrides: stageOverrides(stage, def?.title), kind: def?.kind, lineageId });
    }
  });
}

// ─── 一键全流程（自动驾驶固定流程状态机）─────────────────────────────────────
// 从当前游标起（跳过背景调查），逐阶段：前进游标 → auto 跑本阶段（无计划卡）→ 校验产物。
// 已完成的阶段跳过；某阶段无产物则暂停等用户处理。计划卡/游标推进全部自动。

const fullStop = new Set<string>();

/** 用户点「停止」：标记协作停止（下一阶段不再跑）+ 尝试中断当前运行（signal 打通后可即时中断） */
export function stopFullPipeline(projectId: string): void {
  fullStop.add(projectId);
  abortRun(projectId, 'stopped');
}

/** 用户点单阶段「停止」：中断当前运行（withRun 发 run.failed 终态 + 释放锁；L0.2 已让在途 LLM/搜索即时中断） */
export function stopRun(projectId: string): void {
  fullStop.add(projectId); // 防御：若恰处于一键全流程也一并停下
  abortRun(projectId, 'stopped');
}

/** auto 跑单个阶段（无计划卡）：尽调=顺序 5 专家；其余深研阶段=单专家 */
async function runStageAuto(projectId: string, stage: string): Promise<void> {
  if (!_model) return;
  if (stage === 'background_check') {
    // 背景调查无 agentId（是 overview 不是研究专家）→ 单独跑 runBackgroundCheck
    await runBackgroundCheck(projectId, _model);
    return;
  }
  if (isDueDiligenceStage(stage)) {
    await runDueDiligenceAuto(projectId, _model);
    return;
  }
  const def = PIPELINE_STAGE_MAP[stage];
  if (!def?.agentId) return;
  await runResearchReportAuto(projectId, _model, def.agentId, { overrides: stageOverrides(stage, def.title), kind: def.kind });
}

/** 一键全流程整体超时（默认 40min，覆盖多阶段串行；可用 env 调整） */
const FULL_PIPELINE_TIMEOUT_MS = Number(process.env.FULL_PIPELINE_TIMEOUT_MS ?? 40 * 60 * 1000);

/**
 * 尽调整体超时：5 位专家串行深研，默认 8min 太紧（财务排最后常被切）。
 * 【过渡值】先给 30min 让诊断重跑能完整跑完财务专家、采集真实时延；最终值待拿到数据后在方案里定。
 */
const DUE_DILIGENCE_TIMEOUT_MS = Number(process.env.DUE_DILIGENCE_TIMEOUT_MS ?? 30 * 60 * 1000);

export async function runFullPipeline(projectId: string): Promise<void> {
  enterProjectCtx(projectId);
  if (!_model || isBusy(projectId)) return;
  fullStop.delete(projectId);
  await withRun(projectId, 'full_pipeline', async ({ signal }) => {
    await eventHub.emit({ type: 'pipeline.auto', projectId, status: 'started', at: now() });
    let outcome: 'done' | 'stopped' | 'error' = 'done';
    try {
      const proj = await loadProjectRow(projectId);
      const startIdx = Math.max(0, stageIndex(normalizeStageId(proj?.currentStage))); // 含背景调查(idx 0)：一键全流程即真·全跑
      for (let i = startIdx; i < PIPELINE_STAGE_IDS.length; i++) {
        if (fullStop.has(projectId) || signal.aborted) { outcome = 'stopped'; break; }
        const stage = PIPELINE_STAGE_IDS[i];
        await setStageCursor(projectId, stage);
        await eventHub.emit({ type: 'pipeline.auto', projectId, status: 'stage', stage, at: now() });
        if (await stageHasArtifact(projectId, stage)) continue; // 已完成不重跑
        await runStageAuto(projectId, stage);
        if (!(await stageHasArtifact(projectId, stage))) {
          await emitSystemMsg(projectId, `一键全流程在「${stageTitle(stage)}」阶段未产出结果，已暂停。请手动处理后继续。`);
          outcome = 'error';
          break;
        }
      }
    } finally {
      fullStop.delete(projectId);
      await eventHub.emit({ type: 'pipeline.auto', projectId, status: outcome, at: now() });
    }
  }, { timeoutMs: FULL_PIPELINE_TIMEOUT_MS });
}

// ─── 团队群聊 ────────────────────────────────────────────────────────────────

/**
 * 团队群聊消息入口。
 * - 无 @ 或 @总监 → 总监决策（聊天 / 编排工作流 / 派活）
 * - @某专家 → 该专家在群里直接回答（带共享上下文，不触发工作流）
 */
export async function handleTeamMessage(
  projectId: string,
  text: string,
  mentions: AgentId[] = [],
  refs?: { sources?: string[]; reports?: string[] },
): Promise<void> {
  enterProjectCtx(projectId);
  const convId = await ensureTeamConversation(projectId);
  const refsText = await loadRefsText(projectId, refs);

  // 用户消息入群（正文带引用标注，便于回看；完整引用内容只喂模型不入库）
  const refNote = refsText ? `\n（引用了 ${(refs?.sources?.length ?? 0) + (refs?.reports?.length ?? 0)} 个文件）` : '';
  const userMsg: ChatMessage = {
    id: uid(), projectId, conversationId: convId, authorType: 'user',
    mentions: mentions.length ? mentions : undefined, content: text + refNote, createdAt: now(),
  };
  await eventHub.emit({ type: 'chat.message', projectId, message: userMsg, at: now() });

  const directorTargeted = mentions.length === 0 || mentions.includes('investment_director');
  const experts = mentions.filter((m) => m !== 'investment_director');

  // @ 的专家各自在群里回答（共享上下文，不触发流程）
  for (const agentId of experts) {
    await expertReplyInTeam(projectId, convId, agentId, text, refsText);
  }

  // 无 @ 或 @总监：总监决策
  if (directorTargeted) {
    await directorTurn(projectId, convId, text, refsText);
  }
}

/**
 * 自定义群聊消息入口（用户拉若干专家开的新对话）。
 * - 不 @：全体成员依次回复；@ 某些成员：仅这些人回复（越界 @ 的忽略）。
 * - 每位成员复用 expertReplyInTeam：可直接回答，也可自主产出报告（走计划卡→产出物→扣积分），与私聊一致。
 * - 无总监编排、不触发固定流程：这是一个纯讨论/协作室。
 */
export async function handleCustomMessage(
  projectId: string,
  conversationId: string,
  text: string,
  mentions: AgentId[] = [],
  refs?: { sources?: string[]; reports?: string[] },
): Promise<void> {
  enterProjectCtx(projectId);
  const conv = await getConversation(projectId, conversationId);
  if (!conv || conv.kind !== 'custom') return;
  const members = (conv.members ?? []) as AgentId[];
  if (!members.length) return;

  const refsText = await loadRefsText(projectId, refs);
  const refNote = refsText ? `\n（引用了 ${(refs?.sources?.length ?? 0) + (refs?.reports?.length ?? 0)} 个文件）` : '';
  const userMsg: ChatMessage = {
    id: uid(), projectId, conversationId, authorType: 'user',
    mentions: mentions.length ? mentions : undefined, content: text + refNote, createdAt: now(),
  };
  await eventHub.emit({ type: 'chat.message', projectId, message: userMsg, at: now() });

  // 被 @ 且是本会话成员的 → 仅这些人；无有效 @ → 全体成员
  const targeted = mentions.filter((m) => members.includes(m));
  const responders = targeted.length ? targeted : members;

  // 顺序回复（可读；且 produceReportFromChat 内有 project 级 busy 锁，串行更稳）
  for (const agentId of responders) {
    await expertReplyInTeam(projectId, conversationId, agentId, text, refsText);
  }
}

/** 总监一轮：理解意图 → 旁白 → 必要时编排工作流（仅总监有此权限） */
async function directorTurn(projectId: string, convId: string, text: string, refsText = ''): Promise<void> {
  await eventHub.emit({ type: 'agent.status', projectId, agentId: 'investment_director', status: 'thinking', latestOutput: '理解意图…', conversationId: convId, at: now() });

  // 固定流程当前阶段（约束总监只在本阶段行动）
  const projRow = await loadProjectRow(projectId);
  const currentStage = normalizeStageId(projRow?.currentStage);

  let plan: DirectorPlan;
  if (_model) {
    try {
      const cx = await buildProjectContext({ projectId, conversationId: convId });
      plan = await directorPlan(_model, {
        command: refsText ? `${text}\n\n# 用户引用的内容\n${refsText}` : text,
        projectName: cx.project.name || '本项目',
        projectDesc: cx.project.description,
        factCard: cx.factCard,
        sourcesText: cx.sourcesText,
        reportsText: cx.reportsText,
        historyText: cx.historyText,
        currentStage,
      });
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[orchestrator] directorPlan failed:', err);
      plan = directorKeywordFallback(text);
    }
  } else {
    plan = directorKeywordFallback(text);
  }

  // 旁白（流式）入群
  await streamAgentMessage(projectId, convId, 'investment_director', plan.narration);

  if (isBusy(projectId)) return;
  const model = _model;

  // 更新项目总览（复用单模块 agent）—— 仅「背景调查」阶段可用
  if (plan.refreshOverview?.modules?.length && model) {
    if (currentStage !== 'background_check') {
      await emitSystemMsg(projectId, '总览更新只在「背景调查」阶段可用；如需重做总览，请先回到背景调查阶段。');
      return;
    }
    const refresh = plan.refreshOverview;
    await withRun(projectId, 'background_check', () =>
      refreshOverviewModules(projectId, model, refresh.modules, refresh.focus),
    );
    return;
  }

  // compose 动态编排：不动游标，视为「本阶段内补充分析」，直接跑
  if (plan.compose?.length) {
    const def = composeToWorkflowDef(plan.compose);
    await withRun(projectId, def.id, () => _runner.run(def, projectId));
    return;
  }

  // 内置工作流：交给 runWorkflow 统一处理（含流程闸 + 背景调查特判 + busy 锁）
  if (plan.workflowId) {
    await runWorkflow(projectId, plan.workflowId);
  }
}

/** 把总监的动态编排步骤转成一个临时 WorkflowDef（复用 WorkflowRunner 执行） */
function composeToWorkflowDef(compose: ComposedStep[]): WorkflowDef {
  const seenAgents: AgentId[] = [];
  const steps: WorkflowStep[] = compose.map((c) => {
    // 后续步骤可读到此前步骤所有专家的报告（fan-in），实现真协作
    const inputs: Array<'sources' | AgentId> = ['sources', ...seenAgents];
    seenAgents.push(...c.agents);
    if (c.mode === 'meeting') {
      return { type: 'meeting', agents: c.agents, topic: c.focus, inputs };
    }
    return { type: 'agents', agents: c.agents, parallel: c.parallel ?? false, inputs, focus: c.focus };
  });
  const agentIds = [...new Set(compose.flatMap((c) => c.agents))];
  return {
    id: `dyn_${uid()}`,
    title: '总监定制分析',
    desc: '投资总监根据你的任务临时编排',
    category: 'analysis',
    icon: 'Sparkles',
    steps,
    agentIds,
  };
}

/** 取某专家在本项目的现有文档（最新版），供 AI 判断 supersedes */
async function loadAgentDocs(projectId: string, agentId: AgentId) {
  const rows = await db
    .select({ id: schema.reports.id, title: schema.reports.title, version: schema.reports.version, lineageId: schema.reports.lineageId })
    .from(schema.reports)
    .where(
      and(
        eq(schema.reports.projectId, projectId),
        eq(schema.reports.agentId, agentId),
        eq(schema.reports.isLatest, true),
        eq(schema.reports.status, 'ready'),
      ),
    );
  return rows;
}

/** 由聊天驱动产出一份报告（自定义标题/侧重；supersedes 时续版本）。document 落入产出物筐 */
async function produceReportFromChat(
  projectId: string,
  convId: string,
  agentId: AgentId,
  action: Extract<AgentAction, { kind: 'write_report' }>,
): Promise<void> {
  if (!_model) return;
  const cx = await buildProjectContext({ projectId });
  if (!cx.proj) return;

  // 解析版本归属：supersedesId → 该文档的 lineageId（续版本）
  let lineageId: string | undefined;
  if (action.supersedesId) {
    const [prev] = await db
      .select({ lineageId: schema.reports.lineageId })
      .from(schema.reports)
      .where(and(eq(schema.reports.id, action.supersedesId), eq(schema.reports.projectId, projectId)))
      .limit(1);
    lineageId = prev?.lineageId ?? undefined;
  }

  await streamAgentMessage(projectId, convId, agentId, `好的，我先就《${action.title}》${action.supersedesId ? '（在原报告上优化）' : ''}拟一份研究计划，请在卡片里确认或调整后点「开始研究」。`);
  const model = _model;
  await withRun(projectId, agentId, async () => {
    try {
      // 统一走计划卡：先出计划，等用户确认再深度调研
      await startResearchPlan(projectId, model, agentId, {
        overrides: { title: action.title, focus: action.focus },
        lineageId,
        conversationId: convId,
      });
    } catch (err) {
      console.error('[orchestrator] produceReportFromChat failed:', err);
      await streamAgentMessage(projectId, convId, agentId, '抱歉，拟定研究计划时出错了。');
    }
  });
}

/** 某专家被 @ 后在团队群聊里自主响应：决定 直接回答 还是 产出/优化报告 */
async function expertReplyInTeam(
  projectId: string,
  convId: string,
  agentId: AgentId,
  userText: string,
  refsText = '',
): Promise<void> {
  if (!_model) {
    await streamAgentMessage(projectId, convId, agentId, '系统未配置 LLM 模型，暂时无法回答。');
    return;
  }
  const cx = await buildProjectContext({ projectId, conversationId: convId });
  if (!cx.proj) return;
  const existingDocs = await loadAgentDocs(projectId, agentId);

  await eventHub.emit({ type: 'agent.status', projectId, agentId, status: 'thinking', latestOutput: '思考中…', conversationId: convId, at: now() });
  try {
    const action = await decideAgentAction(
      {
        agentId,
        project: cx.project,
        sourcesText: cx.sourcesText,
        reportsText: cx.reportsText,
        factCard: cx.factCard,
        userMessage: refsText ? `${userText}\n\n# 用户引用的内容\n${refsText}` : userText,
        history: cx.historyText,
        existingDocs,
      },
      _model,
    );
    if (action.kind === 'write_report') {
      await produceReportFromChat(projectId, convId, agentId, action);
    } else {
      // 路由到「回话」→ 用纯文本生成完整答案（不受工具参数长度限制，可长可流式）
      const answer = await runAgentChat({
        agentId, projectId, project: cx.project,
        sourcesText: capToTokens(cx.sourcesText, config.ctx.chatSourcesTokens).text, // 限流：全量灌入会中断连接
        userMessage: refsText ? `${userText}\n\n# 用户引用的内容\n${refsText}` : userText,
        history: cx.historyText, extraContext: cx.reportsText, contextLabel: '团队群聊',
      }, _model, 6000);
      await streamAgentMessage(projectId, convId, agentId, answer);
    }
  } catch (err) {
    console.error('[orchestrator] expertReplyInTeam failed:', err);
    await streamAgentMessage(projectId, convId, agentId, '抱歉，回答时出错了。');
  }
}

/** 资料变更后重建"项目档案卡"，并在描述为空时回填一句话定位（上传资料后异步触发） */
export async function refreshFactCard(projectId: string): Promise<void> {
  if (!_model) return;
  const sources = await loadSourcesText(projectId);
  if (!sources) return;
  const [proj] = await db.select().from(schema.projects).where(eq(schema.projects.id, projectId)).limit(1);
  if (!proj) return;
  try {
    const card = await generateFactCard(_model, { projectName: proj.name, sourcesText: sources });
    if (!card) return;
    const patch: { factCard: string; updatedAt: Date; description?: string } = { factCard: card, updatedAt: new Date() };
    // description 为空/过短时，用事实卡的"一句话定位"回填
    if (!proj.description || proj.description.trim().length < 8) {
      const lines = card.split('\n');
      const linerRaw = lines.find((l) => l.includes('一句话定位')) ?? lines.find((l) => l.trim()) ?? '';
      const oneLiner = linerRaw.replace(/^.*?一句话定位[:：]\s*/, '').replace(/[#*>`-]/g, '').trim();
      if (oneLiner) patch.description = oneLiner.slice(0, 200);
    }
    await db.update(schema.projects).set(patch).where(eq(schema.projects.id, projectId));
  } catch (err) {
    console.error('[orchestrator] refreshFactCard failed:', err);
  }
}

/** 用户介入（HITL） */
export async function intervene(i: Intervention): Promise<void> {
  if (i.kind === 'resolve_blocker') {
    const blockerId = i.payload?.blockerId as string | undefined;
    if (blockerId) await eventHub.emit({ type: 'blocker.resolved', projectId: i.projectId, blockerId, at: now() });
  }
}

// ─── 专家私聊 ────────────────────────────────────────────────────────────────

/**
 * 与指定专家私聊（独立上下文，多轮记忆）。
 * 上下文 = 项目资料 + 本私聊历史 + 该专家自己的报告。不涉及工作流、不派活。
 */
export async function handlePrivateMessage(
  projectId: string,
  agentId: AgentId,
  text: string,
  refs?: { sources?: string[]; reports?: string[] },
): Promise<void> {
  enterProjectCtx(projectId);
  const convId = await ensurePrivateConversation(projectId, agentId);
  const refsText = await loadRefsText(projectId, refs);

  if (!_model) {
    const msg: ChatMessage = { id: uid(), projectId, conversationId: convId, authorType: 'system', content: '系统未配置 LLM 模型', createdAt: now() };
    await eventHub.emit({ type: 'chat.message', projectId, message: msg, at: now() });
    return;
  }

  // 先构建上下文（历史=此前私聊，不含本条），再把用户消息入私聊
  const cx = await buildProjectContext({ projectId, conversationId: convId });
  if (!cx.proj) return;
  const refNote = refsText ? `\n（引用了 ${(refs?.sources?.length ?? 0) + (refs?.reports?.length ?? 0)} 个文件）` : '';
  const userMsg: ChatMessage = { id: uid(), projectId, conversationId: convId, authorType: 'user', content: text + refNote, createdAt: now() };
  await eventHub.emit({ type: 'chat.message', projectId, message: userMsg, at: now() });

  const existingDocs = await loadAgentDocs(projectId, agentId);

  await eventHub.emit({ type: 'agent.status', projectId, agentId, status: 'thinking', latestOutput: '思考中…', conversationId: convId, at: now() });
  try {
    // 私聊里也可自主决定：回答 还是 应求产出/优化文档
    const action = await decideAgentAction(
      {
        agentId,
        project: cx.project,
        sourcesText: cx.sourcesText,
        reportsText: cx.reportsText,
        factCard: cx.factCard,
        userMessage: refsText ? `${text}\n\n# 用户引用的内容\n${refsText}` : text,
        history: cx.historyText,
        existingDocs,
      },
      _model,
    );
    if (action.kind === 'write_report') {
      await produceReportFromChat(projectId, convId, agentId, action);
    } else {
      // 路由到「回话」→ 用纯文本生成完整答案（不受工具参数长度限制，可长可流式）
      const answer = await runAgentChat({
        agentId, projectId, project: cx.project,
        sourcesText: capToTokens(cx.sourcesText, config.ctx.chatSourcesTokens).text, // 限流：全量灌入会中断连接
        userMessage: refsText ? `${text}\n\n# 用户引用的内容\n${refsText}` : text,
        history: cx.historyText, extraContext: cx.reportsText, contextLabel: '与你的私聊',
      }, _model, 6000);
      await streamAgentMessage(projectId, convId, agentId, answer);
    }
  } catch (err) {
    console.error('[orchestrator] handlePrivateMessage failed:', err);
    await streamAgentMessage(projectId, convId, agentId, '抱歉，对话过程中出错了。');
  }
}
