/**
 * 上下文用量观测（P3）。
 * 内存环形缓冲 + 结构化日志 + 埋点，供运维数据页回答「这次分析喂了多少上下文、有没有被截断」。
 * 是纯观测，不影响主流程；失败静默。
 */
import { track } from '../analytics';
import { config } from '../config';

export interface CtxSample {
  at: string;
  projectId: string;
  section: string; // sources / reports / history / factCard
  tokens: number; // 实际注入 token
  budget: number; // 该段预算 token
  files?: number; // 文件数（sources 段）
  truncated?: number; // 被截断的文件数
}

const RING: CtxSample[] = [];
const MAX = 200;

/** 记录一段上下文的用量（写环形缓冲 + 日志 + 埋点）。 */
export function recordCtx(s: Omit<CtxSample, 'at'>): void {
  const sample: CtxSample = { ...s, at: new Date().toISOString() };
  RING.push(sample);
  if (RING.length > MAX) RING.splice(0, RING.length - MAX);
  const win = config.llm.contextTokens;
  const pct = win ? Math.round((sample.tokens / win) * 100) : 0;
  // eslint-disable-next-line no-console
  console.log(
    `[ctx] ${sample.section} ${sample.tokens}/${sample.budget} tok（窗口占比 ${pct}%` +
      `${sample.truncated ? `，截断 ${sample.truncated}/${sample.files} 文件` : ''}） proj=${sample.projectId}`,
  );
  void track('ctx.usage', {
    projectId: sample.projectId,
    props: {
      section: sample.section,
      tokens: sample.tokens,
      budget: sample.budget,
      files: sample.files ?? 0,
      truncated: sample.truncated ?? 0,
    },
  }).catch(() => {});
}

/** 最近 N 条上下文用量样本（最新在前），供运维数据页展示。 */
export function recentCtx(limit = 50): CtxSample[] {
  return RING.slice(-limit).reverse();
}

// 逐文件配额明细：同一份配额只打一次（loadSourcesText 一次运行会被调用多次，避免刷屏）。
const seenDetailSig = new Set<string>();
export function recordSourcesDetail(
  projectId: string,
  files: Array<{ name: string; raw: number; alloc: number; truncated: boolean }>,
): void {
  const sig = projectId + '|' + files.map((f) => `${f.name}:${f.alloc}`).join(',');
  if (seenDetailSig.has(sig)) return;
  if (seenDetailSig.size > 200) seenDetailSig.clear();
  seenDetailSig.add(sig);
  const totalRaw = files.reduce((a, b) => a + b.raw, 0);
  const totalAlloc = files.reduce((a, b) => a + b.alloc, 0);
  // eslint-disable-next-line no-console
  console.log(`[sources-detail] proj=${projectId} 共 ${files.length} 份 · 原始 ${totalRaw} tok → 注入 ${totalAlloc} tok`);
  for (const f of files) {
    const pct = f.raw ? Math.round((f.alloc / f.raw) * 100) : 100;
    // eslint-disable-next-line no-console
    console.log(`  ${f.truncated ? '✂' : '✓'} ${f.name.slice(0, 44).padEnd(46)} ${f.alloc}/${f.raw} tok (${pct}%)`);
  }
}

/** 窗口/预算概览，供运维数据页顶部展示当前配置。 */
export function ctxBudgetOverview() {
  return {
    contextTokens: config.llm.contextTokens,
    sourcesTokens: config.ctx.sourcesTokens,
    reportsTokens: config.ctx.reportsTokens,
    historyTokens: config.ctx.historyTokens,
    factCardTokens: config.ctx.factCardTokens,
    perSourceFloorTokens: config.ctx.perSourceFloorTokens,
  };
}
