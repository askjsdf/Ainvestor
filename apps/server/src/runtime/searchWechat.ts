/**
 * 微信搜一搜客户端（wxrank /weixin/getso）——与博查平行的第二搜索源（公众号文章）。
 * - 无 apiKey → 优雅降级返回空。
 * - 独立串行节流队列（QPS≤3，间隔 ≥350ms），不与博查共用队列（互不拖慢；不同 host）。
 * - key 放在 JSON body（非 header）；仅 http 入口；30s 超时。
 * - 业务码：0 成功（扣 10 积分）；1000 积分不足→告警；9999 超 QPS→退避重试；其余按无结果处理。
 * - 清洗：剥离 <em class="highlight"> 高亮标签；art_url 归一化为 https；site 用公众号名（比裸域名可辨）。
 * - 余额（返回 msg「剩余N积分」）低于阈值时打印告警，提醒充值。
 */
import type { SearchHit } from '@ainvestor/agents';
import { config } from '../config';
import { track } from '../analytics';
import { currentProjectId } from '../analytics/costctx';

/** 微信命中项：在通用 SearchHit 之外多带公众号名与发布时间（用于引用溯源） */
export interface WechatHit extends SearchHit {
  /** 公众号名（作为引用 site 展示） */
  account: string;
  /** 发布时间 */
  pubTime: string;
}

const MIN_GAP_MS = 350; // QPS≤3 → 两次请求最小间隔（比博查 400 略小，够安全）
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// 独立串行队列：同一时刻只有一个 wxrank 请求在途（与博查队列相互独立）
let queue: Promise<unknown> = Promise.resolve();
function schedule<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(async () => {
    const r = await fn();
    await sleep(MIN_GAP_MS);
    return r;
  });
  queue = run.then(() => undefined, () => undefined);
  return run;
}

/** 剥离高亮标签与多余空白 */
function stripTags(s: string): string {
  return (s ?? '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
}

/** mp.weixin.qq.com 链接归一化为 https（避免前端「不安全」提示） */
function toHttps(url: string): string {
  return (url ?? '').trim().replace(/^http:\/\//i, 'https://');
}

/** 从返回 msg（如「剩余751积分」）解析余额，低于阈值告警 */
function checkBalance(msg: string | undefined): void {
  const m = /剩余\s*(\d+)\s*积分/.exec(msg ?? '');
  if (!m) return;
  const bal = Number(m[1]);
  if (bal <= config.wechat.lowBalance) {
    console.warn(`[wechat] ⚠️ wxrank 余额偏低：剩余 ${bal} 积分（≈${(bal / 10) | 0} 次搜索），请尽快充值`);
  }
}

async function callWxrank(keyword: string, count: number, sortType: 0 | 2 | 4): Promise<WechatHit[]> {
  const url = `${config.wechat.baseURL.replace(/\/$/, '')}/weixin/getso`;
  for (let attempt = 0; attempt < 3; attempt++) {
    let json: any;
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ key: config.wechat.apiKey, keyword, sort_type: sortType, page: 1 }),
        signal: AbortSignal.timeout(config.wechat.timeout),
      });
      if (!res.ok) {
        console.warn(`[wechat] getso HTTP ${res.status} for "${keyword}"`);
        return [];
      }
      // 公众号正文偶混入非法控制字符，破坏 JSON → 先清洗再解析
      const raw = await res.text();
      try {
        json = JSON.parse(raw);
      } catch {
        // 去掉非法控制字符（保留 \t\n\r）后重试解析
        json = JSON.parse(raw.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ''));
      }
    } catch (err) {
      console.warn(`[wechat] getso 网络错误 "${keyword}": ${(err as Error).message}`);
      return [];
    }

    const code = Number(json?.code);
    if (code === 9999) {
      const wait = 700 * (attempt + 1);
      console.warn(`[wechat] 9999 超 QPS（重试 ${attempt + 1}/3，等 ${wait}ms）"${keyword}"`);
      await sleep(wait);
      continue;
    }
    if (code === 1000) {
      console.error('[wechat] ❌ wxrank 积分不足（code=1000），请充值；本次微信搜索已跳过');
      return [];
    }
    checkBalance(json?.msg);
    if (code === 0) void track('search.called', { projectId: currentProjectId(), props: { provider: 'wechat', creditCost: 10 } }); // wxrank 0.1 元/次 = 10 积分
    if (code !== 0 || !Array.isArray(json?.data)) return []; // 1004 空集 / 其它 → 无结果

    const hits: WechatHit[] = json.data
      .map((a: any): WechatHit => ({
        title: stripTags(a.title),
        url: toHttps(String(a.art_url ?? '')),
        snippet: stripTags(a.desc),
        account: String(a.wx_name ?? '').trim(),
        pubTime: String(a.pub_time ?? '').trim(),
      }))
      .filter((h: WechatHit) => h.url && h.title)
      .slice(0, count);
    console.log(`[wechat] "${keyword}"(${sortType === 4 ? '最热' : sortType === 2 ? '最新' : '不限'}) → ${hits.length} 命中`);
    return hits;
  }
  console.warn(`[wechat] 9999 用尽重试 "${keyword}"`);
  return [];
}

/**
 * 微信搜一搜。keyword 应为**短关键词**（品类/公司/创始人/话题），不要喂长自然语言 query。
 * sortType：4 最热（默认，做行业/舆情）、2 最新（做动态）、0 不限。
 */
export async function wechatSearch(keyword: string, count = 6, sortType: 0 | 2 | 4 = 4): Promise<WechatHit[]> {
  if (!config.wechat.apiKey) return []; // 未配置 → 优雅降级
  const kw = (keyword ?? '').trim();
  if (!kw) return [];
  try {
    return await schedule(() => callWxrank(kw, count, sortType));
  } catch (err) {
    console.warn(`[wechat] error for "${kw}":`, (err as Error).message);
    return [];
  }
}

/** 映射为通用 SearchHit（供背景调查注入用）：把「公众号 · 时间」折进 snippet 以保留溯源 */
export function wechatToSearchHit(h: WechatHit): SearchHit {
  const tag = [h.account, h.pubTime].filter(Boolean).join(' · ');
  return { title: h.title, url: h.url, snippet: tag ? `【微信·${tag}】${h.snippet}` : h.snippet };
}
