/**
 * Deep research 编排（计划卡 HITL）。
 * 两段：startResearchPlan（出计划→推卡，等用户确认）；runResearchReport（按确认的计划执行→出报告）。
 * 计划由前端持有并在确认时回传，故 server 不需暂存计划。报告走既有 agent.output 事件链落库/渲染。
 */
import type { LanguageModelV1 } from 'ai';
import {
  buildResearchGoal,
  planResearch,
  executeResearch,
  writeReport,
  RefCollector,
  type OnResearchStep,
  type ResearchPlan,
} from '@ainvestor/agents';
import { AGENTS, teamConversationId, type AgentId, type DocumentKind, type OverviewStep, type Report, type ResearchThinkingBlock } from '@ainvestor/shared';
import { eventHub } from '../events/hub';
import { uid } from '../lib';
import { loadProjectRow, factCardOf, loadSourcesText } from './context';
import { buildResearchTools } from './researchTools';
import { refreshProject } from './runner';

const now = () => new Date().toISOString();

// ─── 服务端 pending 计划态 ─────────────────────────────────────────────────
// 计划卡确认时前端只回传（可编辑的）计划步骤；其余上下文（专家/产物类型/会话/版本/侧重）
// 由服务端在出计划时暂存于此，确认时合并。每项目同时只有一个 pending（与 busy 锁一致）。
export interface PendingResearch {
  agentId: AgentId;
  overrides?: ResearchOverrides;
  kind?: DocumentKind;
  lineageId?: string;
  conversationId?: string;
}
const pendingResearch = new Map<string, PendingResearch>();
export function getPendingResearch(projectId: string): PendingResearch | undefined {
  return pendingResearch.get(projectId);
}
export function clearPendingResearch(projectId: string): void {
  pendingResearch.delete(projectId);
}

function emitProgress(projectId: string, agentId: AgentId, kind: string, text: string) {
  const k = (kind === 'plan' ? 'info' : kind) as OverviewStep['kind'];
  const step: OverviewStep = { kind: k, text, at: now() };
  void eventHub.emit({ type: 'research.progress', projectId, agentId, step, at: now() });
}

/** 组装规划用的上下文摘要：项目信息 + 档案卡 + 背景调查总览摘要 */
async function buildContextDigest(projectId: string): Promise<string> {
  const proj = await loadProjectRow(projectId);
  const parts: string[] = [];
  if (proj) parts.push(`项目：${proj.name}（${proj.industry} · ${proj.financingRound}）\n简介：${proj.description}`);
  const fc = factCardOf(proj ?? undefined);
  if (fc) parts.push(`# 项目档案卡\n${fc}`);
  const ov = proj?.overview;
  if (ov?.modules) {
    const lines: string[] = [];
    for (const [k, m] of Object.entries(ov.modules)) {
      if (!m) continue;
      const vals = Object.values(m.fields ?? {})
        .map((f) => f.bp?.value || f.ext?.value)
        .filter(Boolean)
        .slice(0, 3);
      if (vals.length) lines.push(`- ${k}：${vals.join('；')}`);
    }
    if (lines.length) parts.push(`# 背景调查总览（摘要，可用 read_overview_module 取全文）\n${lines.join('\n')}`);
  }
  // BP 摘要：规划阶段也注入 BP 节选，避免"脱离 BP 凭空规划"
  const bp = await loadSourcesText(projectId);
  if (bp) parts.push(`# BP / 上传资料（节选，规划参考；执行期可用 search_sources 取更多）\n${bp.slice(0, 3000)}`);
  return parts.join('\n\n').slice(0, 9000);
}

export interface ResearchOverrides {
  title?: string;
  objective?: string;
  writeInstruction?: string;
  focus?: string;
}

type Ref = { n: number; title: string; url: string; site?: string };

/** 从最终正文里被引用的〔BP p.N〕，提取对应页码的摘要（供「内部资料」tab 展示） */
function buildInternalRefs(markdown: string, bp: string): { page: number; excerpt: string }[] {
  const pages = new Set<number>();
  for (const m of markdown.matchAll(/〔\s*BP\s*p\.?\s*(\d+)\s*〕/g)) pages.add(Number(m[1]));
  if (!pages.size || !bp) return [];
  const map = new Map<number, string>();
  const parts = bp.split(/#\s*第\s*(\d+)\s*页/);
  for (let i = 1; i < parts.length; i += 2) {
    const pg = Number(parts[i]);
    if (!map.has(pg)) map.set(pg, (parts[i + 1] || '').trim());
  }
  return [...pages]
    .sort((a, b) => a - b)
    .map((pg) => ({ page: pg, excerpt: (map.get(pg) || '（该页无文本）').replace(/\s+/g, ' ').slice(0, 220) }));
}

/**
 * 剪枝 + 重排引用：正文里实际引用到的外部来源才保留，并按首次出现顺序重排为 [1][2][3]…
 * 正文 [n] 与参考来源列表编号同步；指向不存在来源的 [n] 直接去掉（避免坏链）。
 */
function renumberCitations(input: string, all: Ref[]): { markdown: string; references: Ref[] } {
  // 归一化：模型常把外部引用误写成全角〔n〕/【n】，统一成半角 [n]（〔BP…〕〔推断〕等非数字保持原样）
  const md = input.replace(/[〔【]\s*(\d+)\s*[〕】]/g, '[$1]');
  const byN = new Map(all.map((r) => [r.n, r]));
  const order: number[] = [];
  for (const m of md.matchAll(/\[(\d+)\]/g)) {
    const n = Number(m[1]);
    if (byN.has(n) && !order.includes(n)) order.push(n);
  }
  const remap = new Map(order.map((old, i) => [old, i + 1]));
  const markdown = md.replace(/\[(\d+)\]/g, (_m, d) => {
    const nn = remap.get(Number(d));
    return nn ? `[${nn}]` : ''; // 去掉指向不存在来源的编号
  });
  const references = order.map((old, i) => ({ ...byN.get(old)!, n: i + 1 }));
  return { markdown, references };
}

/** 规划失败时的兜底计划（保证流程不卡死） */
function defaultPlan(title: string): ResearchPlan {
  return {
    title,
    steps: [
      { id: 1, question: '核验项目方在 BP 中自述的关键事实（团队/数据/进展）是否可信', why: '识别包装与硬伤' },
      { id: 2, question: '查证所在行业/品类的市场规模、增长与政策环境', why: '判断赛道与时机' },
      { id: 3, question: '梳理竞争格局与本项目的差异化壁垒', why: '评估可持续优势' },
      { id: 4, question: '识别本角色视角下最关键的风险点', why: '为决策提供依据' },
    ],
    sources: ['内部总览', 'web搜索'],
  };
}

/** 阶段1：制定研究计划并推送计划卡（等用户确认/修改）。note=用户对计划的调整要求（重新规划时）。 */
export async function startResearchPlan(
  projectId: string,
  model: LanguageModelV1,
  agentId: AgentId,
  opts?: { overrides?: ResearchOverrides; note?: string; kind?: DocumentKind; lineageId?: string; conversationId?: string },
): Promise<ResearchPlan> {
  const goal = buildResearchGoal(agentId, opts?.overrides);
  // 暂存 pending 上下文，供确认时合并（计划步骤由前端回传）
  pendingResearch.set(projectId, {
    agentId, overrides: opts?.overrides, kind: opts?.kind, lineageId: opts?.lineageId, conversationId: opts?.conversationId,
  });
  emitProgress(projectId, agentId, 'plan', '正在制定研究计划…');
  let ctx = await buildContextDigest(projectId);
  if (opts?.note?.trim()) ctx += `\n\n# 用户对研究计划的调整要求（请据此修订计划）\n${opts.note.trim()}`;
  let plan: ResearchPlan;
  try {
    plan = await planResearch(model, { goal, contextDigest: ctx });
  } catch (err) {
    console.error('[research] planResearch failed, fallback:', err);
    emitProgress(projectId, agentId, 'error', '自动规划失败，已生成默认计划，可手动编辑后开始');
    plan = defaultPlan(goal.title);
  }
  await eventHub.emit({ type: 'research.plan', projectId, agentId, title: goal.title, plan, at: now() });
  return plan;
}

/**
 * 自动 deep research（无计划卡）：planResearch(失败兜底) → runResearchReport。
 * 用于多专家阶段（尽调/投委会）与对话写报告——这些场景不逐一弹卡，但同样走深度研究引擎。
 */
export async function runResearchReportAuto(
  projectId: string,
  model: LanguageModelV1,
  agentId: AgentId,
  opts?: { overrides?: ResearchOverrides; lineageId?: string; conversationId?: string; runId?: string },
): Promise<Report> {
  const goal = buildResearchGoal(agentId, opts?.overrides);
  const ctx = await buildContextDigest(projectId);
  let plan: ResearchPlan;
  try {
    plan = await planResearch(model, { goal, contextDigest: ctx }, (s) => emitProgress(projectId, agentId, s.kind, s.text));
  } catch (err) {
    console.error('[research] auto planResearch failed, fallback:', err);
    plan = defaultPlan(goal.title);
  }
  return runResearchReport(projectId, model, { agentId, plan, overrides: opts?.overrides, lineageId: opts?.lineageId, conversationId: opts?.conversationId, runId: opts?.runId });
}

/** 阶段2：按已确认计划执行 deep research → 产出报告（带引用）。 */
export async function runResearchReport(
  projectId: string,
  model: LanguageModelV1,
  opts: { agentId: AgentId; plan: ResearchPlan; overrides?: ResearchOverrides; kind?: DocumentKind; lineageId?: string; conversationId?: string; runId?: string },
): Promise<Report> {
  const { agentId, plan } = opts;
  const goal = buildResearchGoal(agentId, opts.overrides);
  const kind: DocumentKind = opts.kind ?? 'report';
  const runId = opts.runId ?? `research_${uid()}`;
  const reportId = uid();
  const onStep: OnResearchStep = (s) => emitProgress(projectId, agentId, s.kind, s.text);
  clearPendingResearch(projectId);

  const skeleton: Report = {
    id: reportId, projectId, runId, agentId, kind, title: goal.title, markdown: '',
    lineageId: opts.lineageId, conversationId: opts.conversationId, status: 'streaming', createdAt: now(), updatedAt: now(),
  };
  await eventHub.emit({ type: 'agent.status', projectId, agentId, status: 'scanning', latestOutput: '开始深度调研…', progress: 20, at: now() });
  await eventHub.emit({ type: 'agent.output', projectId, agentId, report: skeleton, at: now() });

  try {
    const refs = new RefCollector();
    const tools = buildResearchTools(projectId, refs);
    const trace: ResearchThinkingBlock[] = [];
    const exec = await executeResearch(
      model,
      {
        goal, plan, tools, budget: goal.budget, refs,
        onThinking: (b) => {
          trace.push(b);
          void eventHub.emit({ type: 'research.thinking', projectId, agentId, block: b, at: now() });
        },
      },
      onStep,
    );
    await eventHub.emit({ type: 'agent.status', projectId, agentId, status: 'writing', latestOutput: '撰写报告…', progress: 70, at: now() });
    // 写作期注入 BP 全文（带页码），保证 grounding；search_sources 在执行期已做补充
    const bp = await loadSourcesText(projectId);
    const w = await writeReport(model, { goal, plan, findings: exec.findings, references: refs.list(), budget: goal.budget, sourcesText: bp.slice(0, 16000) }, onStep);
    // 剪枝 + 重排：只保留正文引用到的外部来源，并把 [20][22][45] 重排成 [1][2][3]（正文与列表同步）
    const { markdown, references } = renumberCitations(w.markdown, refs.list());
    const internalRefs = buildInternalRefs(markdown, bp);
    // eslint-disable-next-line no-console
    console.log(`[research][${agentId}] 📝 报告完成：外部来源 ${references.length} 条（搜集 ${refs.list().length} 条）/ 内部BP页 ${internalRefs.length} / 思考块 ${trace.length}`);

    const CHUNK = 16;
    for (let i = 0; i < markdown.length; i += CHUNK) {
      await eventHub.emit({ type: 'agent.token', projectId, agentId, targetId: reportId, target: 'report', delta: markdown.slice(i, i + CHUNK), at: now() });
    }
    const final: Report = {
      ...skeleton, markdown, scores: w.scores, radar: w.radar, totalScore: w.totalScore,
      conclusion: w.conclusion, references, internalRefs, trace, status: 'ready', updatedAt: now(),
    };
    await eventHub.emit({ type: 'agent.output', projectId, agentId, report: final, at: now() });
    await eventHub.emit({ type: 'agent.status', projectId, agentId, status: 'done', latestOutput: w.conclusion ?? `${AGENTS[agentId]?.roleCh ?? ''}完成`, progress: 100, at: now() });
    // 专家在对话框里的一句话总结（#3）
    const convId = opts.conversationId ?? teamConversationId(projectId);
    await eventHub.emit({
      type: 'chat.message', projectId,
      message: { id: uid(), projectId, conversationId: convId, authorType: 'agent', agentId, content: `📄 《${goal.title}》已完成${w.totalScore != null ? `（评分 ${w.totalScore}）` : ''}。${w.conclusion ?? ''}`, createdAt: now() },
      at: now(),
    });
    await refreshProject(projectId);
    return final;
  } catch (err) {
    const errReport: Report = { ...skeleton, markdown: `> ⚠️ 深度调研失败：${String(err).slice(0, 200)}`, status: 'error', updatedAt: now() };
    await eventHub.emit({ type: 'agent.output', projectId, agentId, report: errReport, at: now() });
    await eventHub.emit({ type: 'agent.status', projectId, agentId, status: 'error', latestOutput: '调研失败', progress: 0, at: now() });
    throw err;
  }
}
