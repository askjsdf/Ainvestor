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
  const baseURL = cfg.baseURL || 'https://api.deepseek.com';
  const isDeepSeek = cfg.provider === 'deepseek' || /deepseek\.com/i.test(baseURL);
  const provider = createOpenAICompatible({
    name: cfg.provider,
    apiKey: cfg.apiKey,
    baseURL,
    // DeepSeek V4（v4-pro/v4-flash）默认走「思考模式」，而思考模式不支持 tool_choice /
    // 强制工具调用（generateObject、决策工具都会 400）。关闭思考 = 旧 deepseek-chat 的
    // 非思考模式，恢复对工具调用与 JSON 结构化输出的支持。通过 fetch 给每个请求体注入
    // thinking:{type:'disabled'}（等价于 OpenAI SDK 的 extra_body）。
    ...(isDeepSeek
      ? {
          fetch: (url, options) => {
            let opts = options;
            if (opts && typeof opts.body === 'string') {
              try {
                const b = JSON.parse(opts.body);
                if (b && typeof b === 'object' && !('thinking' in b)) {
                  b.thinking = { type: 'disabled' };
                  opts = { ...opts, body: JSON.stringify(b) };
                }
              } catch {
                /* 非 JSON body：原样透传 */
              }
            }
            return fetch(url, opts);
          },
        }
      : {}),
  });
  return provider(cfg.model || 'deepseek-v4-flash');
}
