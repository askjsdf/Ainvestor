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
import { currentProjectId, currentRunSignal } from '../analytics/costctx';
import { sleep, createSerialQueue, anySignal } from '../lib';

const MIN_GAP_MS = 400; // 两次请求最小间隔
/** 单次搜索请求超时（毫秒），挡住连接 stall。可用 env 调整。 */
const SEARCH_TIMEOUT_MS = Number(process.env.SEARCH_TIMEOUT_MS ?? 20_000);
// 串行队列：保证同一时刻只有一个博查请求在途（与微信队列相互独立）
const schedule = createSerialQueue(MIN_GAP_MS);

async function callBocha(query: string, count: number): Promise<SearchHit[]> {
  const key = config.search.apiKey;
  const url = `${config.search.baseURL.replace(/\/$/, '')}/v1/web-search`;
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ query, count, summary: true }),
      // 超时 + 运行级中断（L0.2）：连接 stall 或用户「停止」→ 立即中断
      signal: anySignal([currentRunSignal()], SEARCH_TIMEOUT_MS),
    });
    if (res.status === 429) {
      const wait = 800 * (attempt + 1);
      console.warn(`[search] bocha 429 (重试 ${attempt + 1}/3，等 ${wait}ms) "${query}"`);
      await sleep(wait);
      continue;
    }
    if (!res.ok) {
      // 非限流失败（403 配额/欠费/权限、5xx 等）：不再静默——分类打点 + 显式告警（供运维看板/告警用）
      console.error(`[search] ⚠️ bocha ${res.status} for "${query}" —— 疑似配额/权限问题，外部检索已降级为空，请检查博查账户`);
      void track('ext.error', { projectId: currentProjectId(), props: { provider: 'bocha', status: res.status } });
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
