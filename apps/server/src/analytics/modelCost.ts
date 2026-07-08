/**
 * 模型包装：观测每次 LLM 生成的 token 用量，按当前 projectId 记 llm.usage 事件（成本核算）。
 * 只在 server 侧包装（agents 层保持纯净）。流式(chat)暂不统计，主力成本在报告生成的 generateText/Object。
 */
import { wrapLanguageModel, type LanguageModelV1 } from 'ai';
import { track } from './index';
import { currentProjectId } from './costctx';

export function wrapModelForCost(model: LanguageModelV1 | null): LanguageModelV1 | null {
  if (!model) return null;
  return wrapLanguageModel({
    model,
    middleware: {
      wrapGenerate: async ({ doGenerate }) => {
        const r = await doGenerate();
        const u = r.usage;
        if (u) {
          const prompt = u.promptTokens ?? 0;
          const completion = u.completionTokens ?? 0;
          void track('llm.usage', { projectId: currentProjectId(), props: { prompt, completion, total: prompt + completion } });
        }
        return r;
      },
    },
  });
}
