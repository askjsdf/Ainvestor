import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { LanguageModelV1 } from 'ai';

export interface LlmConfig {
  provider: string;
  model: string;
  apiKey: string;
  baseURL: string;
}

/** 创建 LLM 模型（DeepSeek 等 OpenAI 兼容）。无 key 或 mock → 返回 null（编排器回退脚本）。 */
export function createModel(cfg: LlmConfig): LanguageModelV1 | null {
  if (cfg.provider === 'mock') return null;
  // LM Studio 本地服务器不需要 API key，使用自定义 fetch 跳过 Authorization header
  if (cfg.provider === 'lm-studio') {
    const provider = createOpenAICompatible({
      name: cfg.provider,
      apiKey: '',
      baseURL: cfg.baseURL || 'http://127.0.0.1:1234/v1',
      fetch: (url, options) => {
        const modifiedOptions = { ...options };
        if (modifiedOptions.headers) {
          const headers = new Headers(modifiedOptions.headers as HeadersInit);
          headers.delete('Authorization');
          modifiedOptions.headers = headers;
        }
        return fetch(url, modifiedOptions);
      },
    });
    return provider(cfg.model || 'lm-studio');
  }
  if (!cfg.apiKey) return null;
  const provider = createOpenAICompatible({
    name: cfg.provider,
    apiKey: cfg.apiKey,
    baseURL: cfg.baseURL || 'https://api.deepseek.com',
  });
  return provider(cfg.model || 'deepseek-chat');
}
