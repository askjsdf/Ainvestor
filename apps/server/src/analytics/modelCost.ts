/**
 * 模型包装：观测每次 LLM 生成的 token 用量，按当前 projectId 记 llm.usage 事件（成本核算）。
 * 只在 server 侧包装（agents 层保持纯净）。流式(chat)暂不统计，主力成本在报告生成的 generateText/Object。
 */
import { wrapLanguageModel, type LanguageModelV1 } from 'ai';
import { track } from './index';
import { currentProjectId, currentRunSignal } from './costctx';
import { anySignal } from '../lib';

/**
 * 主模型失败 → 自动切备用模型（稳定性方案 L2.1）。
 * 中止类失败（用户「停止」/看门狗超时导致的 abort）不兜底——那是有意取消，不该再烧备用额度。
 * 供应商 4xx/5xx、网络错误、模型名变更（7/25 事故那类）→ 切备用。
 */
export function withFallback(primary: LanguageModelV1 | null, fallback: LanguageModelV1 | null): LanguageModelV1 | null {
  if (!primary) return fallback;
  if (!fallback) return primary;
  const onFail = (params: { abortSignal?: AbortSignal }, e: unknown): boolean => {
    if (params.abortSignal?.aborted) return false; // 中止 → 不兜底，直接抛
    // eslint-disable-next-line no-console
    console.warn('[llm] ⚠️ 主模型失败，切换备用模型：', String((e as Error)?.message ?? e).slice(0, 140));
    void track('llm.fallback', { projectId: currentProjectId(), props: { reason: String((e as Error)?.message ?? e).slice(0, 120) } });
    return true;
  };
  return wrapLanguageModel({
    model: primary,
    middleware: {
      wrapGenerate: async ({ doGenerate, params }) => {
        try {
          return await doGenerate();
        } catch (e) {
          if (!onFail(params, e)) throw e;
          return await fallback.doGenerate(params);
        }
      },
      wrapStream: async ({ doStream, params }) => {
        try {
          return await doStream();
        } catch (e) {
          if (!onFail(params, e)) throw e;
          return await fallback.doStream(params);
        }
      },
    },
  });
}

export function wrapModelForCost(model: LanguageModelV1 | null): LanguageModelV1 | null {
  if (!model) return null;
  return wrapLanguageModel({
    model,
    middleware: {
      // 把「当前运行的中断信号」并入每次 LLM 调用的 abortSignal（稳定性方案 L0.2）：
      // 看门狗超时 / 用户「停止」→ 立即中断在途的 generateText / generateObject。
      transformParams: async ({ params }) => {
        const run = currentRunSignal();
        if (run) params.abortSignal = anySignal([params.abortSignal, run]);
        return params;
      },
      wrapGenerate: async ({ doGenerate }) => {
        const t0 = Date.now();
        const r = await doGenerate();
        const ms = Date.now() - t0;
        const u = r.usage;
        if (u) {
          const prompt = u.promptTokens ?? 0;
          const completion = u.completionTokens ?? 0;
          void track('llm.usage', { projectId: currentProjectId(), props: { prompt, completion, total: prompt + completion } });
          // 诊断埋点（前置2/3）：每次 LLM 调用的真实输入/输出 token + 耗时。
          // 用于校准上下文预算与超时（输入越大越慢），设计完可下线或收敛为采样。
          const ts = new Date().toISOString().slice(11, 19);
          // eslint-disable-next-line no-console
          console.log(`[llm-perf ${ts}] in=${prompt} out=${completion} tok · ${ms}ms · proj=${currentProjectId() ?? '-'}`);
        }
        return r;
      },
    },
  });
}
