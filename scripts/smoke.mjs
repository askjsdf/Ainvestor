#!/usr/bin/env node
/**
 * 部署前 · 外部依赖冒烟自检（稳定性方案 L3.2）。
 * 上线/重启前先对 LLM + 搜索 + 三家余额各打一枪真实调用，把「模型名被停用 / key 失效 / 配额见底」
 * 这类问题挡在用户之前——正是 7/25 事故的教训（当时改了模型名，等用户卡了才发现）。
 *
 * 用法：pnpm smoke   （在仓库根目录运行；自动读取 apps/server/.env.local）
 * 退出码：LLM 不可用 → 1（关键，阻断部署）；其余仅告警 → 0。
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

// ---- 读取 apps/server/.env.local（不覆盖已存在的环境变量，与 run-server.mjs 一致）----
const env = { ...process.env };
const envPath = path.join(process.cwd(), 'apps', 'server', '.env.local');
if (existsSync(envPath)) {
  for (const raw of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 0) continue;
    const k = line.slice(0, eq).trim();
    let v = line.slice(eq + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (k && env[k] == null) env[k] = v;
  }
}

const TIMEOUT = Number(env.SMOKE_TIMEOUT_MS ?? 30000);
const results = [];
const add = (name, status, detail, critical = false) => results.push({ name, status, detail, critical });
const sig = () => AbortSignal.timeout(TIMEOUT);

async function checkLLM() {
  const provider = env.LLM_PROVIDER ?? 'mock';
  const model = env.LLM_MODEL ?? '';
  const key = env.LLM_API_KEY ?? '';
  const base = (env.LLM_BASE_URL || 'https://api.deepseek.com').replace(/\/$/, '');
  if (!key || provider === 'mock') return add('LLM', 'skip', '未配置（mock 或无 key）');
  const isDeepSeek = /deepseek/i.test(provider) || /deepseek\.com/i.test(base);
  const body = { model, messages: [{ role: 'user', content: 'ping' }], max_tokens: 1 };
  if (isDeepSeek) body.thinking = { type: 'disabled' };
  try {
    const res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify(body),
      signal: sig(),
    });
    if (res.ok) return add(`LLM ${provider}:${model}`, 'ok', '可正常生成');
    const t = await res.text();
    add(`LLM ${provider}:${model}`, 'fail', `HTTP ${res.status} · ${t.slice(0, 180)}`, true);
  } catch (e) {
    add(`LLM ${provider}:${model}`, 'fail', e.message, true);
  }
}

async function checkBochaSearch() {
  const key = env.BOCHA_API_KEY ?? '';
  if (!key) return add('博查搜索', 'skip', '未配置 BOCHA_API_KEY');
  const base = (env.BOCHA_BASE_URL || 'https://api.bochaai.com').replace(/\/$/, '');
  try {
    const res = await fetch(`${base}/v1/web-search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ query: '测试', count: 1, summary: false }),
      signal: sig(),
    });
    if (res.ok) return add('博查搜索', 'ok', '检索正常');
    add('博查搜索', 'fail', `HTTP ${res.status}（403 多为配额/权限问题）`);
  } catch (e) {
    add('博查搜索', 'fail', e.message);
  }
}

async function checkBalance(name, url, headers, parse, unit, lowThreshold) {
  try {
    const res = await fetch(url, { headers, signal: sig() });
    if (!res.ok) return add(name, 'fail', `HTTP ${res.status}`);
    const v = parse(await res.json());
    if (v == null || Number.isNaN(v)) return add(name, 'warn', '返回无法解析余额');
    const low = lowThreshold != null && v < lowThreshold;
    add(name, low ? 'warn' : 'ok', `余额 ${v.toLocaleString()} ${unit}${low ? ' ⚠️ 偏低，请充值' : ''}`);
  } catch (e) {
    add(name, 'fail', e.message);
  }
}

async function main() {
  await checkLLM();
  await checkBochaSearch();
  const tasks = [];
  if ((env.LLM_PROVIDER ?? '') === 'deepseek' && env.LLM_API_KEY) {
    const base = (env.LLM_BASE_URL || 'https://api.deepseek.com').replace(/\/$/, '');
    tasks.push(checkBalance('DeepSeek 余额', `${base}/user/balance`, { Authorization: `Bearer ${env.LLM_API_KEY}` },
      (j) => Number(j?.balance_infos?.[0]?.total_balance), '元', 10));
  }
  if (env.BOCHA_API_KEY) {
    tasks.push(checkBalance('博查余额', 'https://api.bocha.cn/v1/fund/remaining', { Authorization: `Bearer ${env.BOCHA_API_KEY}` },
      (j) => Number(j?.data?.remaining), '元', 50));
  }
  if (env.WXRANK_API_KEY || env.WXRANK_KEY) {
    const wkey = env.WXRANK_API_KEY || env.WXRANK_KEY;
    const wbase = (env.WXRANK_BASE_URL || 'http://data.wxrank.com').replace(/\/$/, '');
    tasks.push(checkBalance('微信搜索余额', `${wbase}/weixin/score?key=${encodeURIComponent(wkey)}`, {},
      (j) => { const m = /剩余\s*(\d+)\s*积分/.exec(String(j?.msg ?? '')); return m ? Number(m[1]) : NaN; }, '积分', 200));
  }
  await Promise.all(tasks);

  // ---- 报告 ----
  const icon = { ok: '✅', warn: '⚠️ ', fail: '❌', skip: '⏭️ ' };
  console.log('\n=== 外部依赖冒烟自检 ===');
  for (const r of results) console.log(`${icon[r.status]} ${r.name}${r.detail ? ' — ' + r.detail : ''}`);
  const criticalFail = results.some((r) => r.status === 'fail' && r.critical);
  const anyFail = results.some((r) => r.status === 'fail');
  const anyWarn = results.some((r) => r.status === 'warn');
  console.log(
    '\n结论：' +
      (criticalFail ? '❌ 关键依赖(LLM)不可用，请勿部署/需先修复。'
        : anyFail ? '⚠️  有非关键依赖异常（搜索降级仍可跑），请知悉。'
          : anyWarn ? '⚠️  可用，但有余额偏低等告警，建议尽快处理。'
            : '✅ 全部正常。'),
  );
  process.exit(criticalFail ? 1 : 0);
}

main().catch((e) => { console.error('smoke 自检异常：', e); process.exit(1); });
