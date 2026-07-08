/**
 * 外部搜索客户端（项目总览/背景调查用）。v1 博查 Bocha Web Search。
 * - 无 apiKey → 优雅降级返回空。
 * - 全局串行节流：低配 key 扛不住并发突发（会 429），故所有搜索排队、间隔发起。
 * - 429 退避重试。
 * - 成功也打日志（query → 命中数），便于排查"哪些模块搜了什么、拿到什么"。
 */
import type { SearchHit } from '@ainvestor/agents';
import { config } from '../config';
import { track } from '../analytics';
import { currentProjectId } from '../analytics/costctx';

const MIN_GAP_MS = 400; // 两次请求最小间隔
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// 串行队列：保证同一时刻只有一个博查请求在途
let queue: Promise<unknown> = Promise.resolve();
function schedule<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(async () => {
    const r = await fn();
    await sleep(MIN_GAP_MS);
    return r;
  });
  queue = run.then(() => undefined, () => undefined); // 保持队列存活
  return run;
}

async function callBocha(query: string, count: number): Promise<SearchHit[]> {
  const key = config.search.apiKey;
  const url = `${config.search.baseURL.replace(/\/$/, '')}/v1/web-search`;
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ query, count, summary: true }),
    });
    if (res.status === 429) {
      const wait = 800 * (attempt + 1);
      console.warn(`[search] bocha 429 (重试 ${attempt + 1}/3，等 ${wait}ms) "${query}"`);
      await sleep(wait);
      continue;
    }
    if (!res.ok) {
      console.warn(`[search] bocha ${res.status} for "${query}"`);
      return [];
    }
    const json: any = await res.json();
    const pages =
      json?.data?.webPages?.value ?? json?.data?.results ?? json?.webPages?.value ?? json?.results ?? [];
    const hits: SearchHit[] = (Array.isArray(pages) ? pages : [])
      .map((p: any): SearchHit => ({
        title: (p.name ?? p.title ?? '').toString().trim(),
        url: (p.url ?? p.link ?? '').toString().trim(),
        snippet: (p.summary ?? p.snippet ?? p.description ?? '').toString().replace(/\s+/g, ' ').trim().slice(0, 300),
      }))
      .filter((h: SearchHit) => h.url);
    console.log(`[search] "${query}" → ${hits.length} 命中`);
    void track('search.called', { projectId: currentProjectId(), props: { provider: 'bocha' } });
    return hits;
  }
  console.warn(`[search] bocha 429 用尽重试 "${query}"`);
  return [];
}

export async function bochaSearch(query: string, count = 5): Promise<SearchHit[]> {
  if (!config.search.apiKey) return []; // 未配置 → 优雅降级
  try {
    return await schedule(() => callBocha(query, count));
  } catch (err) {
    console.warn(`[search] bocha error for "${query}":`, (err as Error).message);
    return [];
  }
}
