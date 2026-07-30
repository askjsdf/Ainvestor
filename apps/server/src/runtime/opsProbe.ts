/**
 * 外部依赖余额 / 健康探测（稳定性方案 L1.2）。
 * 定期调用各服务的余额接口，结果缓存在内存供运维看板读取（PGlite 单进程，无需分布式缓存）。
 * 三家已确认的余额接口（均免费、不消耗业务额度）：
 *   DeepSeek: GET {base}/user/balance            → balance_infos[0].total_balance（元）
 *   博查 Bocha: GET https://api.bocha.cn/v1/fund/remaining → data.remaining（元） ※域名≠搜索域名
 *   微信 wxrank: GET http://data.wxrank.com/weixin/score?key= → msg「剩余N积分」
 * GLM 无标准余额接口 → 暂不探测。
 */
import { config } from '../config';
import { track } from '../analytics';

const now = () => new Date().toISOString();
const PROBE_TIMEOUT_MS = Number(process.env.OPS_PROBE_TIMEOUT_MS ?? 10_000);
const PROBE_INTERVAL_MS = Number(process.env.OPS_PROBE_INTERVAL_MS ?? 10 * 60 * 1000);

export interface BalanceInfo {
  provider: string;
  label: string;
  ok: boolean;
  /** 数值余额（元 / 积分）；查询失败为 null */
  value: number | null;
  unit: string;
  note?: string;
  at: string;
}

const cache = new Map<string, BalanceInfo>();

export function getBalances(): BalanceInfo[] {
  return [...cache.values()];
}

function set(info: BalanceInfo) {
  cache.set(info.provider, info);
  if (info.ok && info.value != null) {
    void track('ext.balance', { props: { provider: info.provider, value: info.value, unit: info.unit } });
  } else {
    void track('ext.error', { props: { provider: info.provider, op: 'balance', note: (info.note ?? '').slice(0, 120) } });
  }
}

async function getJson(url: string, headers: Record<string, string>): Promise<any> {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function probeDeepSeek(): Promise<void> {
  if (config.llm.provider !== 'deepseek' || !config.llm.apiKey) return;
  const base = (config.llm.baseURL || 'https://api.deepseek.com').replace(/\/$/, '');
  try {
    const j = await getJson(`${base}/user/balance`, { Authorization: `Bearer ${config.llm.apiKey}` });
    const info = Array.isArray(j?.balance_infos) ? j.balance_infos[0] : undefined;
    const value = info ? Number(info.total_balance) : NaN;
    set({ provider: 'deepseek', label: 'DeepSeek', ok: !Number.isNaN(value), value: Number.isNaN(value) ? null : value, unit: info?.currency || 'CNY', at: now() });
  } catch (e) {
    set({ provider: 'deepseek', label: 'DeepSeek', ok: false, value: null, unit: 'CNY', note: (e as Error).message, at: now() });
  }
}

async function probeBocha(): Promise<void> {
  if (!config.search.apiKey) return;
  try {
    // 余额接口固定域名 api.bocha.cn（与搜索 api.bochaai.com 独立）
    const j = await getJson('https://api.bocha.cn/v1/fund/remaining', { Authorization: `Bearer ${config.search.apiKey}` });
    const value = Number(j?.data?.remaining);
    set({ provider: 'bocha', label: '博查 Bocha', ok: !Number.isNaN(value), value: Number.isNaN(value) ? null : value, unit: '元', at: now() });
  } catch (e) {
    set({ provider: 'bocha', label: '博查 Bocha', ok: false, value: null, unit: '元', note: (e as Error).message, at: now() });
  }
}

async function probeWechat(): Promise<void> {
  if (!config.wechat.apiKey) return;
  const base = (config.wechat.baseURL || 'http://data.wxrank.com').replace(/\/$/, '');
  try {
    const j = await getJson(`${base}/weixin/score?key=${encodeURIComponent(config.wechat.apiKey)}`, {});
    const m = /剩余\s*(\d+)\s*积分/.exec(String(j?.msg ?? ''));
    const value = m ? Number(m[1]) : NaN;
    set({ provider: 'wechat', label: '微信搜一搜', ok: !Number.isNaN(value), value: Number.isNaN(value) ? null : value, unit: '积分', at: now() });
  } catch (e) {
    set({ provider: 'wechat', label: '微信搜一搜', ok: false, value: null, unit: '积分', note: (e as Error).message, at: now() });
  }
}

/** 跑一轮全部探测（并发） */
export async function probeAll(): Promise<void> {
  await Promise.allSettled([probeDeepSeek(), probeBocha(), probeWechat()]);
}

let timer: ReturnType<typeof setInterval> | null = null;

/** 启动定期探测（服务启动后调用）。无任何外部 key 时静默空转。 */
export function startOpsProbe(): void {
  if (timer) return;
  void probeAll(); // 启动即探一次
  timer = setInterval(() => void probeAll(), PROBE_INTERVAL_MS);
  if (typeof timer.unref === 'function') timer.unref(); // 不阻止进程退出
}
