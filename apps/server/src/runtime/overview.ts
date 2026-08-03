/**
 * 项目总览编排：背景调查（全量 fan-out）+ 单模块按需更新（复用）。
 * 失败隔离：单模块出错不影响其他；结果按模块分块存 projects.overview。
 */
import type { LanguageModelV1 } from 'ai';
import { eq } from 'drizzle-orm';
import { MODULE_KEYS, runAnchors, runModuleAgent } from '@ainvestor/agents';
import type { OverviewModule, OverviewModuleKey, ProjectOverview, OverviewAnchors } from '@ainvestor/shared';
import { db, schema } from '../db';
import { eventHub } from '../events/hub';
import { loadSourcesText, loadProjectRow } from './context';
import { bochaSearch } from './search';
import { wechatSearch, wechatToSearchHit } from './searchWechat';
import { draftNotesFromOverview } from './notes';
import { refreshProject } from './runner';
import { config } from '../config';
import type { SearchFn } from '@ainvestor/agents';

const now = () => new Date().toISOString();
const search = (q: string) => bochaSearch(q, 6);

// 背景调查中受益于公众号视角的模块（其余模块纯博查，省钱）
const WECHAT_MODULES = new Set<OverviewModuleKey>(['team', 'market', 'competition', 'risk', 'traction']);
// 每个受益模块最多补几次微信搜索（控成本 + QPS）
const WECHAT_PER_MODULE = Number(process.env.WXRANK_MAX_PER_MODULE ?? 2);

// 微信搜一搜要「单个精确实体」（公司名/人名/品类），不要博查那种消歧组合长句。
// 直接用锚点里已抽好的干净实体，按模块取最相关的几条。
function wechatQueriesFor(key: OverviewModuleKey, a: OverviewAnchors): string[] {
  const cat = (a.category || a.sector || '').trim();
  const company = (a.companyName || '').trim();
  const founders = (a.founders ?? []).map((f) => f.trim()).filter(Boolean);
  const comps = (a.knownCompetitors ?? []).map((c) => c.trim()).filter(Boolean);
  const uniq = (arr: string[]) => [...new Set(arr.filter(Boolean))];
  switch (key) {
    case 'team':        return uniq([...founders, company]); // 创始人名、公司名各搜一次（精确单实体）
    case 'market':      return uniq([cat]);
    case 'competition': return uniq([cat, ...comps]);
    case 'traction':    return uniq([company, cat]);
    case 'risk':        return uniq([cat, company]);
    default:            return uniq([cat, company]);
  }
}

/**
 * 为某模块选择搜索函数：
 * - 非受益模块 / 未配置微信 → 纯博查；
 * - 受益模块 → 博查照旧搜组合 query；微信改搜「锚点精确单实体」（与博查解耦），每模块最多 WECHAT_PER_MODULE 条。
 */
function makeSearchFor(key: OverviewModuleKey, anchors: OverviewAnchors): SearchFn {
  if (!config.wechat.apiKey || !WECHAT_MODULES.has(key)) return search;
  const wxQueries = wechatQueriesFor(key, anchors).slice(0, WECHAT_PER_MODULE);
  let wxIdx = 0;
  return async (q: string) => {
    const wxKw = wxIdx < wxQueries.length ? wxQueries[wxIdx++] : null; // 精确单实体，非博查的组合词
    const [bocha, wx] = await Promise.all([
      bochaSearch(q, 6),
      wxKw ? wechatSearch(wxKw, 5, 4) : Promise.resolve([]),
    ]);
    return [...bocha, ...wx.map(wechatToSearchHit)];
  };
}

/** 有限并发 map */
async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T, i: number) => Promise<R>): Promise<R[]> {
  const ret: R[] = new Array(items.length);
  let idx = 0;
  async function worker() {
    while (idx < items.length) {
      const i = idx++;
      ret[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return ret;
}

/** 背景调查：建立/重建整份项目总览 */
function emitProgress(projectId: string, moduleKey: OverviewModuleKey | 'anchors', s: { kind: any; text: string; at: string }) {
  void eventHub.emit({ type: 'overview.progress', projectId, moduleKey, step: s, at: now() });
}
function overallStatus(modules: ProjectOverview['modules']): ProjectOverview['status'] {
  const vals = Object.values(modules);
  if (vals.some((m) => m?.status === 'running')) return 'running';
  if (vals.some((m) => m?.status === 'error')) return 'partial';
  return 'ready';
}

export async function runBackgroundCheck(projectId: string, model: LanguageModelV1): Promise<void> {
  const proj = await loadProjectRow(projectId);
  if (!proj) return;
  const bpText = await loadSourcesText(projectId);
  if (!bpText) {
    await eventHub.emit({ type: 'overview.updated', projectId, scope: 'all', status: 'error', at: now() });
    await emitSystem(projectId, '请先上传项目资料（BP 等），再进行背景调查。');
    return;
  }

  // 先放 10 个 running 占位，前端立即看到结构
  const modules: ProjectOverview['modules'] = {};
  for (const k of MODULE_KEYS) modules[k] = { key: k, status: 'running', version: 1, updatedAt: now(), fields: {} };
  let anchors = proj.overview?.anchors ?? { companyName: '', founders: [], products: [], category: '', sector: '', knownCompetitors: [] };
  const persist = async (scope: 'all' | OverviewModuleKey, final = false) => {
    const overview: ProjectOverview = {
      status: final ? overallStatus(modules) : 'running',
      anchors, completeness: computeCompleteness(modules), updatedAt: now(), modules: { ...modules },
    };
    await store(projectId, overview, final ? deriveFactCard(overview) : undefined);
    await eventHub.emit({ type: 'overview.updated', projectId, scope, status: overview.status, at: now() });
  };
  await persist('all');

  let finalized = false;
  try {
    anchors = await runAnchors(model, bpText, (s) => emitProgress(projectId, 'anchors', s));

    await mapLimit(MODULE_KEYS, 4, async (key) => {
      const block = await runModuleAgent({
        moduleKey: key, bpText, anchors, search: makeSearchFor(key, anchors), model, maxQueries: config.search.maxPerModule,
        capChars: config.ctx.overviewChars,
        onStep: (s) => emitProgress(projectId, key, s),
      }).catch((err): OverviewModule => ({ key, status: 'error', version: 1, updatedAt: now(), error: (err as Error).message, fields: {} }));
      modules[key] = block;            // 不同 key，无写冲突
      await persist(key);              // 每个模块完成即落库 + 通知前端渲染
    });

    await persist('all', true);
    finalized = true;
    await refreshProject(projectId);   // 背景调查完成 → 刷新卡片派生数据（含已分析%）
    void draftNotesFromOverview(projectId); // 背调后起草「项目笔记」初稿（缺失/冲突）
  } finally {
    // 终态兜底（稳定性方案 L0.3 #1）：任何异常/中止都不把总览永久钉在 running——
    // 仍在 running 的模块翻成 error，整体收敛为 partial，重跑/进入下一步的出口才不会被锁死。
    // （不吞异常：原始错误继续抛出，交由 withRun 发 run.failed 终态事件。）
    if (!finalized) {
      for (const k of MODULE_KEYS) {
        const m = modules[k];
        if (!m || m.status === 'running') {
          modules[k] = { key: k, status: 'error', version: m?.version ?? 1, updatedAt: now(), error: '背景调查未完成（已中止）', fields: m?.fields ?? {} };
        }
      }
      await persist('all', true).catch(() => {});
    }
  }
}

/** 按需更新指定模块（投资总监复用 / 单模块重试） */
export async function refreshOverviewModules(
  projectId: string, model: LanguageModelV1, keys: OverviewModuleKey[], focus?: string,
): Promise<void> {
  const proj = await loadProjectRow(projectId);
  if (!proj) return;
  const bpText = await loadSourcesText(projectId);
  if (!bpText) return;
  const prev: ProjectOverview = proj.overview ?? emptyOverview();
  const anchors = prev.anchors ?? (await runAnchors(model, bpText, (s) => emitProgress(projectId, 'anchors', s)));
  const modules = { ...prev.modules };

  // 标记目标模块为 running
  for (const k of keys) modules[k] = { key: k, status: 'running', version: (prev.modules[k]?.version ?? 0) + 1, updatedAt: now(), fields: prev.modules[k]?.fields ?? {} };
  const persist = async (scope: 'all' | OverviewModuleKey, final = false) => {
    const overview: ProjectOverview = {
      ...prev, anchors, modules: { ...modules },
      completeness: computeCompleteness(modules),
      status: final ? overallStatus(modules) : 'running', updatedAt: now(),
    };
    await store(projectId, overview, final ? deriveFactCard(overview) : undefined);
    await eventHub.emit({ type: 'overview.updated', projectId, scope, status: overview.status, at: now() });
  };
  await persist(keys.length === 1 ? keys[0] : 'all');

  await mapLimit(keys, 4, async (key) => {
    const block = await runModuleAgent({
      moduleKey: key, bpText, anchors, search: makeSearchFor(key, anchors), model, focus,
      maxQueries: config.search.maxPerModule, version: (prev.modules[key]?.version ?? 0) + 1,
      capChars: config.ctx.overviewChars,
      onStep: (s) => emitProgress(projectId, key, s),
    }).catch((err): OverviewModule => ({ key, status: 'error', version: (prev.modules[key]?.version ?? 0) + 1, updatedAt: now(), error: (err as Error).message, fields: {} }));
    modules[key] = block;
    await persist(key);
  });

  await persist(keys.length === 1 ? keys[0] : 'all', true);
}

// ---- helpers ----
function emptyOverview(): ProjectOverview {
  return { status: 'idle', completeness: 0, updatedAt: now(), modules: {} };
}
async function store(projectId: string, overview: ProjectOverview, factCard?: string) {
  const patch: Record<string, unknown> = { overview, updatedAt: new Date() };
  if (factCard) patch.factCard = factCard;
  await db.update(schema.projects).set(patch).where(eq(schema.projects.id, projectId));
}
async function emitSystem(projectId: string, content: string) {
  const { uid } = await import('../lib');
  const { teamConversationId } = await import('@ainvestor/shared');
  await eventHub.emit({
    type: 'chat.message', projectId,
    message: { id: uid(), projectId, conversationId: teamConversationId(projectId), authorType: 'system', content, createdAt: now() },
    at: now(),
  });
}

/** 档案完整度 = 非缺口字段 / 总字段 */
function computeCompleteness(modules: ProjectOverview['modules']): number {
  let total = 0, filled = 0;
  for (const m of Object.values(modules)) {
    if (!m) continue;
    for (const f of Object.values(m.fields)) {
      total++;
      if (f.status !== 'gap') filled++;
    }
  }
  return total ? Math.round((filled / total) * 100) : 0;
}

/** 由 overview 派生 factCard（喂给下游 11 专家，保持唯一事实源） */
function deriveFactCard(o: ProjectOverview): string {
  const v = (mk: OverviewModuleKey, id: string) => {
    const f = o.modules[mk]?.fields[id];
    return (f?.bp?.value || f?.ext?.value || '未披露').replace(/\s+/g, ' ').trim();
  };
  return [
    `一句话定位：${v('positioning', 'oneLiner')}`,
    `- 赛道/阶段：${v('positioning', 'sector')} / ${v('positioning', 'stage')}`,
    `- 团队：${v('team', 'members')}`,
    `- 产品/技术：${v('product', 'form')}`,
    `- 商业模式：${v('businessModel', 'revenue')}`,
    `- 市场：${v('market', 'size')}`,
    `- 本轮融资：${v('funding', 'round')}`,
    `- 核心风险：${v('risk', 'risks')}`,
  ].join('\n');
}
