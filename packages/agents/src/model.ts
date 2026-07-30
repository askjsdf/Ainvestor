import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { LanguageModelV1 } from 'ai';

export interface LlmConfig {
  provider: string;
  model: string;
  apiKey: string;
  baseURL: string;
  /** 每次 LLM 请求的硬超时（毫秒），挡住「连接 stall 永不返回」。由 server 从 env 注入；缺省 180s。 */
  timeoutMs?: number;
}

/** 默认每请求超时（毫秒）：DeepSeek 长报告生成也够，且远超正常耗时以免误伤。 */
const DEFAULT_LLM_TIMEOUT_MS = 180_000;

/**
 * 合并上游 signal（AI SDK / 运行级中断）与一个超时 → 任一触发即 abort。
 * 不依赖 AbortSignal.any，跨 Node 版本安全。
 */
function withTimeout(upstream: AbortSignal | null | undefined, ms: number): AbortSignal {
  const ctrl = new AbortController();
  const timer = setTimeout(() => {
    if (!ctrl.signal.aborted) ctrl.abort(new DOMException('llm-timeout', 'TimeoutError'));
  }, ms);
  ctrl.signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
  if (upstream) {
    if (upstream.aborted) ctrl.abort(upstream.reason);
    else upstream.addEventListener('abort', () => { if (!ctrl.signal.aborted) ctrl.abort(upstream.reason); }, { once: true });
  }
  return ctrl.signal;
}

/** 创建 LLM 模型（DeepSeek 等 OpenAI 兼容）。无 key 或 mock → 返回 null（编排器回退脚本）。 */
export function createModel(cfg: LlmConfig): LanguageModelV1 | null {
  if (cfg.provider === 'mock') return null;
  const LLM_TIMEOUT_MS = cfg.timeoutMs ?? DEFAULT_LLM_TIMEOUT_MS;
  // LM Studio 本地服务器不需要 API key，使用自定义 fetch 跳过 Authorization header
  if (cfg.provider === 'lm-studio') {
    const provider = createOpenAICompatible({
      name: cfg.provider,
      apiKey: '',
      baseURL: cfg.baseURL || 'http://127.0.0.1:1234/v1',
      fetch: (url, options) => {
        const opts: RequestInit = { ...options };
        if (opts.headers) {
          const headers = new Headers(opts.headers as HeadersInit);
          headers.delete('Authorization');
          opts.headers = headers;
        }
        opts.signal = withTimeout(opts.signal, LLM_TIMEOUT_MS);
        return fetch(url, opts);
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
    // 统一 fetch 包装：① 每请求超时（L0.2，防 hang）② DeepSeek 关闭思考模式（恢复工具调用 / JSON 结构化输出）。
    // 超时会合并上游 signal（AI SDK 重试 / withRun 运行级中断），使看门狗与「停止」能即时中断在途 LLM。
    fetch: (url, options) => {
      let opts: RequestInit = { ...options };
      if (isDeepSeek && typeof opts.body === 'string') {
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
      opts.signal = withTimeout(opts.signal, LLM_TIMEOUT_MS);
      return fetch(url, opts);
    },
  });
  return provider(cfg.model || 'deepseek-v4-flash');
}
