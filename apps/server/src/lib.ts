import { nanoid } from 'nanoid';

export const uid = (prefix = '') => `${prefix}${nanoid(12)}`;

/** 睡眠 ms */
export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * 合并多个 AbortSignal → 任一 abort 则结果 abort（跨 Node 版本安全，不依赖 AbortSignal.any）。
 * 外加一个可选超时 ms。用于把「运行级中断」与「单次请求超时」叠加到一个 fetch 的 signal 上。
 */
export function anySignal(signals: (AbortSignal | undefined | null)[], timeoutMs?: number): AbortSignal {
  const ctrl = new AbortController();
  const cleanup: (() => void)[] = [];
  const onAbort = (reason?: unknown) => {
    if (!ctrl.signal.aborted) ctrl.abort(reason);
    cleanup.forEach((fn) => fn());
  };
  for (const s of signals) {
    if (!s) continue;
    if (s.aborted) { onAbort((s as AbortSignal).reason); break; }
    const h = () => onAbort((s as AbortSignal).reason);
    s.addEventListener('abort', h, { once: true });
    cleanup.push(() => s.removeEventListener('abort', h));
  }
  if (timeoutMs && !ctrl.signal.aborted) {
    const t = setTimeout(() => onAbort(new DOMException('timeout', 'TimeoutError')), timeoutMs);
    cleanup.push(() => clearTimeout(t));
  }
  return ctrl.signal;
}

/**
 * 串行节流队列工厂：返回的 schedule 保证同一时刻只有一个任务在途，相邻任务间至少间隔 minGapMs。
 * 各调用方各自 create 一个独立队列（如博查、微信各一条，互不拖慢）。
 */
export function createSerialQueue(minGapMs: number) {
  let queue: Promise<unknown> = Promise.resolve();
  return function schedule<T>(fn: () => Promise<T>): Promise<T> {
    const run = queue.then(async () => {
      const r = await fn();
      await sleep(minGapMs);
      return r;
    });
    queue = run.then(() => undefined, () => undefined); // 保持队列存活
    return run;
  };
}

/** Date → 相对时间显示（前端 Project.updatedAt / Source.uploadedAt 是展示字符串） */
export function relativeTime(d: Date | string): string {
  const date = typeof d === 'string' ? new Date(d) : d;
  const diff = Date.now() - date.getTime();
  const min = Math.floor(diff / 60000);
  if (min < 1) return '刚刚';
  if (min < 60) return `${min} 分钟前`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} 小时前`;
  const day = Math.floor(hr / 24);
  return `${day} 天前`;
}
