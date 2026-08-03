/**
 * WorkflowRunner — 通用工作流执行器。
 * 接受任何 WorkflowDef（固定的或动态组装的），按 steps 依次/并行跑 agent，
 * 全程通过 EventHub 广播事件驱动前端。
 * 无门禁、无硬编码业务逻辑——纯执行。
 */
import { type LanguageModelV1 } from 'ai';
import { and, eq } from 'drizzle-orm';
import {
  AGENTS,
  WORKFLOW_DEF_MAP,
  PIPELINE_STAGES,
  DUE_DILIGENCE_SUBSTEPS,
  isDueDiligenceStage,
  teamConversationId,
  type AgentId,
  type AgentStep,
  type DocumentStep,
  type MeetingStep,
  type SynthesizeStep,
  type WorkflowDef,
  type WorkflowStep,
  type Report,
  type RadarPoint,
  type Deliverable,
  type ChatMessage,
  type RunNode,
  type AgentRuntimeStatus,
} from '@ainvestor/shared';
import { runAgentMeetingTurn, synthesizeMemo, buildDeck, type AgentReportCtx, type ProduceCtx } from '@ainvestor/agents';
import { eventHub } from '../events/hub';
import { loadSourcesText, factCardOf } from './context';
import { db, schema } from '../db';
import { uid } from '../lib';
import { storage } from '../storage';
import { generateWord, generatePptx } from './docgen';

// ─── 内部工具 ──────────────────────────────────────────────────────────────────

const now = () => new Date().toISOString();
const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 每个项目的运行态（内存，服务重启则重置） */
const projectRunIds = new Map<string, string>();

function getRunId(projectId: string): string {
  let id = projectRunIds.get(projectId);
  if (!id) {
    id = `run_${uid()}`;
    projectRunIds.set(projectId, id);
  }
  return id;
}

async function emitStatus(
  projectId: string,
  agentId: AgentId,
  st: AgentRuntimeStatus,
  latestOutput?: string,
  progress?: number,
) {
  await eventHub.emit({ type: 'agent.status', projectId, agentId, status: st, latestOutput, progress, at: now() });
}

async function emitChat(projectId: string, agentId: AgentId, content: string, meeting = false) {
  const message: ChatMessage = {
    id: uid(), projectId, conversationId: teamConversationId(projectId),
    authorType: 'agent', agentId, content, createdAt: now(),
  };
  await eventHub.emit(
    meeting
      ? { type: 'meeting.message', projectId, message, at: now() }
      : { type: 'chat.message', projectId, message, at: now() },
  );
}

async function emitSystem(projectId: string, content: string) {
  const message: ChatMessage = {
    id: uid(), projectId, conversationId: teamConversationId(projectId),
    authorType: 'system', content, createdAt: now(),
  };
  await eventHub.emit({ type: 'chat.message', projectId, message, at: now() });
}

// ─── 输入解析 ──────────────────────────────────────────────────────────────────

/** 从 DB 按 step.inputs 解析上下文（项目信息 + 全量资料 + 上游报告全文 + 档案卡，均按预算） */
async function resolveInputs(step: { inputs: Array<'sources' | AgentId> }, projectId: string): Promise<{
  project: AgentReportCtx['project'];
  sourcesText: string;
  upstream: AgentReportCtx['upstream'];
  factCard: string;
}> {
  const [proj] = await db.select().from(schema.projects).where(eq(schema.projects.id, projectId)).limit(1);
  const sourcesText = await loadSourcesText(projectId); // 全量资料（按预算）

  const upstreamAgentIds = step.inputs.filter((i) => i !== 'sources') as AgentId[];
  const allReports = await db.select().from(schema.reports).where(eq(schema.reports.projectId, projectId));
  const upstream = allReports
    .filter((r) => upstreamAgentIds.includes(r.agentId as AgentId) && r.status === 'ready' && r.isLatest)
    .map((r) => ({
      nickname: AGENTS[r.agentId as AgentId]?.nickname ?? r.agentId,
      title: r.title,
      conclusion: r.conclusion ?? '',
      markdown: r.markdown ?? '', // 上游报告全文，供交叉印证
    }));

  return {
    project: {
      name: proj?.name ?? '',
      industry: proj?.industry ?? '',
      financingRound: proj?.financingRound ?? '',
      description: proj?.description ?? '',
    },
    sourcesText,
    upstream,
    factCard: factCardOf(proj),
  };
}

// ─── 项目刷新（阶段/评分/雷达/风险） ──────────────────────────────────────────

function norm100(score?: number | null): number | null {
  if (score == null) return null;
  return Math.min(100, Math.max(0, Math.round(score)));
}

export async function refreshProject(projectId: string) {
  const [proj] = await db.select().from(schema.projects).where(eq(schema.projects.id, projectId)).limit(1);
  if (!proj) return;
  const reps = (await db.select().from(schema.reports).where(eq(schema.reports.projectId, projectId)))
    .filter((r) => r.isLatest); // 聚合只看每个 lineage 的最新版
  const ready = (id: AgentId) => reps.find((r) => r.agentId === id && r.status === 'ready');
  const sc = (id: AgentId) => norm100(ready(id)?.totalScore);

  // 先尝试从初步筛选报告的 scores 中提取12维分数并映射
  let radarFromPreScreen: RadarPoint[] | null = null;
  let preTotalScore: number | null = null;
  if (ready('preliminary_screening')) {
    const preReport = reps.find((r) => r.agentId === 'preliminary_screening');
    if (preReport) {
      preTotalScore = norm100(preReport.totalScore);
      const scores = preReport.scores;
      if (scores && scores.length >= 5) {
        // 关键词容错匹配：模型即使换了维度名（含关键词即可命中），避免静默归零
        const entries = scores.map((s) => [s.dimension, s.score] as const);
        const one = (kw: string[]): number | null => {
          const hit = entries.find(([dim]) => kw.some((k) => dim.includes(k)));
          return hit ? hit[1] : null;
        };
        const many = (kw: string[]): number[] =>
          entries.filter(([dim]) => kw.some((k) => dim.includes(k))).map(([, v]) => v);
        const avg = (arr: number[]) => (arr.length ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : null);

        const techScore = one(['技术', '工程', '研发']);
        const marketScores = many(['市场', '问题', '客户', '需求', '赛道', '竞争']);
        const riskScores = many(['法律', '法务', '合规', '财务', '风险', '风控']);
        const teamScore = one(['团队', '创始', '创业']);
        const productScore = one(['产品', '方案', 'SWOT', '商业']);

        radarFromPreScreen = [
          { subject: '技术', score: techScore ?? 0, fullMark: 100 },
          { subject: '市场', score: avg(marketScores) ?? 0, fullMark: 100 },
          { subject: '风控', score: avg(riskScores) ?? 0, fullMark: 100 },
          { subject: '团队', score: teamScore ?? 0, fullMark: 100 },
          { subject: '产品', score: productScore ?? 0, fullMark: 100 },
        ];
      }
    }
  }
  
  // 优先使用从初步筛选映射的雷达图，如果没有才用各专家单独的报告
  let radar: RadarPoint[];
  if (radarFromPreScreen) {
    radar = radarFromPreScreen;
  } else {
    radar = [
      { subject: '技术', score: sc('tech_savvy_master') ?? 0, fullMark: 100 },
      { subject: '市场', score: sc('market_researcher') ?? 0, fullMark: 100 },
      { subject: '风控', score: sc('legal_expert') ?? 0, fullMark: 100 },
      { subject: '团队', score: sc('preliminary_screening') ?? 0, fullMark: 100 },
      { subject: '产品', score: sc('business_analyst') ?? 0, fullMark: 100 },
    ];
  }

  // 计算 aiConfidence：优先用初步筛选的总分，其次用雷达图5个维度的平均分
  const ai =
    sc('investment_manager') ??
    sc('investment_analyst') ??
    preTotalScore ??
    (() => {
      const radarScores = radar.map((r) => r.score).filter((n): n is number => n != null && n > 0);
      if (radarScores.length > 0) {
        return Math.round(radarScores.reduce((a, b) => a + b, 0) / radarScores.length);
      }
      const ds = (
        ['tech_savvy_master', 'business_analyst', 'market_researcher', 'legal_expert', 'financial_analyst'] as AgentId[]
      )
        .map(sc)
        .filter((n): n is number => n != null);
      return ds.length ? Math.round(ds.reduce((a, b) => a + b, 0) / ds.length) : null;
    })() ??
    sc('preliminary_screening');

  const lf = [sc('legal_expert'), sc('financial_analyst')].filter((n): n is number => n != null);
  const risk =
    lf.length
      ? Math.min(...lf) < 50
        ? 'high'
        : Math.min(...lf) < 70
          ? 'medium'
          : 'low'
      : proj.riskLevel;

  let stage = proj.stage;
  if (ready('investment_manager')) stage = 'decision';
  else if (ready('tech_savvy_master') || ready('financial_analyst')) stage = 'due_diligence';
  else if (ready('preliminary_screening')) stage = 'screening';

  // 已分析% = 固定流程完成的「分析单元」/ 总单元（背景调查 1 + 各报告，尽调拆 5 份）
  const reportUnits: { agentId: AgentId; kind: 'report' | 'memo' }[] = [];
  let hasOverviewUnit = false;
  for (const st of PIPELINE_STAGES) {
    if (st.id === 'background_check') { hasOverviewUnit = true; continue; }
    if (isDueDiligenceStage(st.id)) {
      for (const sub of DUE_DILIGENCE_SUBSTEPS) reportUnits.push({ agentId: sub.agentId, kind: 'report' });
      continue;
    }
    if (st.agentId) reportUnits.push({ agentId: st.agentId, kind: st.kind ?? 'report' });
  }
  const totalUnits = (hasOverviewUnit ? 1 : 0) + reportUnits.length;
  let doneUnits = 0;
  if (hasOverviewUnit && (proj.overview?.status === 'ready' || proj.overview?.status === 'partial')) doneUnits++;
  for (const u of reportUnits) {
    if (reps.some((r) => r.agentId === u.agentId && (r.kind ?? 'report') === u.kind && r.status === 'ready')) doneUnits++;
  }
  const analyzedPercent = totalUnits ? Math.round((doneUnits / totalUnits) * 100) : 0;

  await db
    .update(schema.projects)
    .set({ aiConfidence: ai ?? proj.aiConfidence, radar, riskLevel: risk, stage, analyzedPercent, updatedAt: new Date() })
    .where(eq(schema.projects.id, projectId));
}

// ─── Step 执行器 ───────────────────────────────────────────────────────────────

async function runAgentStep(
  step: AgentStep,
  projectId: string,
  runId: string,
  model: LanguageModelV1 | null,
  opts: RunnerOpts,
) {
  const runOne = async (agentId: AgentId) => {
    await emitStatus(projectId, agentId, 'scanning', '分析材料中…', 15);
    if (!model) {
      await delay(1200);
      await emitStatus(projectId, agentId, 'done', '（无 LLM，跳过）', 100);
      return;
    }
    const t0 = Date.now(); // 诊断埋点（前置2）：单专家端到端耗时，用于设计尽调超时（5 专家串行 × 单专家耗时）
    try {
      // 统一走 deep research 引擎（自动规划，无计划卡；refreshProject 在引擎内）
      const { runResearchReportAuto } = await import('./research');
      const report = await runResearchReportAuto(projectId, model, agentId, { overrides: { focus: step.focus }, runId });
      // eslint-disable-next-line no-console
      console.log(`[expert-perf ${new Date().toISOString().slice(11, 19)}] ${agentId} 完成 · ${Math.round((Date.now() - t0) / 1000)}s`);
      await emitChat(projectId, agentId, report.conclusion ?? `${AGENTS[agentId].roleCh}分析完成。`);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(`[runner] agent ${agentId} failed（${Math.round((Date.now() - t0) / 1000)}s）:`, err);
      await emitStatus(projectId, agentId, 'error', '分析失败', 0);
    }
  };

  // 根据设置选择执行策略
  if (step.parallel && opts.parallel) {
    const maxParallel = opts.maxParallel ?? 10;
    if (maxParallel <= 1) {
      // 1个并行就等同于串行
      for (const id of step.agents) await runOne(id);
    } else {
      // 使用受限并发池执行
      const results: Promise<void>[] = [];
      const executing = new Set<Promise<void>>();

      for (let i = 0; i < step.agents.length; i++) {
        const id = step.agents[i];
        // 稍微错开一点时间，避免完全同时请求
        const promise = delay(i * 100).then(() => runOne(id));
        results.push(promise);
        executing.add(promise);

        // 达到最大并行数时，等待任意一个完成再继续
        if (executing.size >= maxParallel) {
          await Promise.race(executing);
        }

        // 移除已完成的
        promise.finally(() => executing.delete(promise));
      }

      await Promise.all(results);
    }
  } else {
    // 强制串行
    for (const id of step.agents) await runOne(id);
  }
}

/** 一场真·会议：主持开场 → 专家按序发言（后者见前者、可交锋）→ 主持总结 */
async function runMeetingStep(
  step: MeetingStep,
  projectId: string,
  model: LanguageModelV1 | null,
  opts: RunnerOpts,
) {
  const topic = step.topic ?? '围绕本项目的投资分析与关键判断展开讨论';
  const ctx = await resolveInputs({ inputs: step.inputs ?? ['sources'] }, projectId);
  const upstream = ctx.upstream.map((u) => ({ nickname: u.nickname, conclusion: u.conclusion }));
  const meetMaxTokens = Math.min(opts.maxTokens, 900);

  // 主持开场
  await emitStatus(projectId, 'meeting_manager', 'meeting', '主持会议…', 10);
  await emitChat(projectId, 'meeting_manager', `【投委会开始】议题：${topic}`, true);

  const prior: { nickname: string; content: string }[] = [];
  for (const agentId of step.agents) {
    await emitStatus(projectId, agentId, 'meeting', '发言中…', 50);
    if (!model) {
      await delay(800);
      await emitStatus(projectId, agentId, 'idle', '', 100);
      continue;
    }
    try {
      const text = await runAgentMeetingTurn(
        { agentId, project: ctx.project, sourcesText: ctx.sourcesText, topic, prior, upstream },
        model,
        meetMaxTokens,
      );
      await emitChat(projectId, agentId, text, true);
      prior.push({ nickname: AGENTS[agentId]?.nickname ?? agentId, content: text });
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(`[runner] meeting turn ${agentId} failed:`, err);
      await emitStatus(projectId, agentId, 'error', '发言失败', 0);
    }
    await emitStatus(projectId, agentId, 'idle', '', 100);
  }

  // 主持总结（会议管理专家收尾）
  if (model && prior.length) {
    await emitStatus(projectId, 'meeting_manager', 'writing', '汇总会议…', 80);
    try {
      const summary = await runAgentMeetingTurn(
        {
          agentId: 'meeting_manager',
          project: ctx.project,
          sourcesText: '',
          topic: `请用一段话客观梳理本场会议各方的共识、主要分歧与推进条件（不替投资人裁决投/不投，如有倾向仅作参考）。议题：${topic}`,
          prior,
          upstream,
        },
        model,
        meetMaxTokens,
      );
      await emitChat(projectId, 'meeting_manager', `【会议纪要】${summary}`, true);
    } catch {
      /* ignore summary failure */
    }
  }
  await emitStatus(projectId, 'meeting_manager', 'idle', '', 100);
}

/** AI 二次综合：读全部最新 ready 报告 → 产出 memo/deck 文档（进 reports 表，kind=memo/deck，自动版本归组） */
async function runSynthesizeStep(
  step: SynthesizeStep,
  projectId: string,
  runId: string,
  model: LanguageModelV1 | null,
  opts: RunnerOpts,
) {
  if (!model) {
    await emitSystem(projectId, '系统未配置 LLM，无法生成综合产出。');
    return;
  }
  const [proj] = await db.select().from(schema.projects).where(eq(schema.projects.id, projectId)).limit(1);
  const rows = await db
    .select()
    .from(schema.reports)
    .where(and(eq(schema.reports.projectId, projectId), eq(schema.reports.status, 'ready'), eq(schema.reports.isLatest, true)));
  const reports = rows
    .filter((r) => (r.kind ?? 'report') === 'report')
    .map((r) => ({
      nickname: AGENTS[r.agentId as AgentId]?.nickname ?? r.agentId,
      title: r.title,
      conclusion: r.conclusion ?? '',
      markdown: r.markdown ?? '',
    }));

  const ctx: ProduceCtx = {
    agentId: step.agent,
    projectId,
    runId,
    project: {
      name: proj?.name ?? '',
      industry: proj?.industry ?? '',
      financingRound: proj?.financingRound ?? '',
      description: proj?.description ?? '',
    },
    reports,
    sourcesText: await loadSourcesText(projectId),
    factCard: factCardOf(proj),
    focus: step.focus,
    emit: (e) => eventHub.emit(e),
  };
  if (step.kind === 'memo') await synthesizeMemo(ctx, model, opts.maxTokens);
  else await buildDeck(ctx, model, opts.maxTokens);
  await refreshProject(projectId);
}

async function runDocumentStep(step: DocumentStep, projectId: string) {
  await emitStatus(projectId, 'investment_director', 'writing', `生成《${step.name}》…`, 20);
  const id = uid();
  const d: Deliverable = { id, projectId, name: step.name, kind: step.format === 'ppt' ? 'ppt' : 'word', status: 'generating', progress: 0, updatedAt: '刚刚' };
  await eventHub.emit({ type: 'deliverable.updated', projectId, deliverable: d, at: now() });

  const [proj] = await db.select().from(schema.projects).where(eq(schema.projects.id, projectId)).limit(1);
  const allReports = await db.select().from(schema.reports).where(eq(schema.reports.projectId, projectId));
  const reps = allReports
    .filter((r) => {
      if (r.status !== 'ready') return false;
      if (step.fromAgents?.length) return step.fromAgents.includes(r.agentId as AgentId);
      return true;
    })
    .map((r) => ({
      ...r,
      scores: r.scores ?? undefined,
      radar: r.radar ?? undefined,
      totalScore: r.totalScore ?? undefined,
      conclusion: r.conclusion ?? undefined,
    })) as unknown as Report[];

  await eventHub.emit({ type: 'deliverable.updated', projectId, deliverable: { ...d, progress: 50 }, at: now() });

  const buf =
    step.format === 'ppt'
      ? await generatePptx(step.name, proj?.name ?? '项目', reps)
      : await generateWord(step.name, proj?.name ?? '项目', reps);

  const key = `deliverables/${projectId}/${id}`;
  await storage.put(key, buf);
  await db.update(schema.deliverables).set({ storageKey: key }).where(eq(schema.deliverables.id, id));

  await eventHub.emit({ type: 'deliverable.updated', projectId, deliverable: { ...d, status: 'ready', progress: 100 }, at: now() });
  await emitChat(projectId, 'investment_director', `《${step.name}》已生成，可在右侧下载。`);
  await emitStatus(projectId, 'investment_director', 'idle', '团队就绪', 0);
}

// ─── WorkflowRunner（对外暴露的主类） ──────────────────────────────────────────

export interface RunnerOpts {
  /** false = 强制串行（本地模型用，防止并发超出 context/显存） */
  parallel: boolean;
  /** 最大并行数，本地模型建议 ≤5，云端可用 10+ */
  maxParallel?: number;
  /** 报告正文最大 token 数；本地模型建议 ≤3500，云端可用 12000 */
  maxTokens: number;
}

export class WorkflowRunner {
  constructor(
    private model: LanguageModelV1 | null,
    private opts: RunnerOpts = { parallel: true, maxTokens: 12000 },
  ) {}

  /**
   * 运行一个工作流（固定的或动态组装的）。
   * @param def   WorkflowDef（可以是 WORKFLOW_DEF_MAP 里的固定定义，也可以是动态组装的）
   * @param projectId
   */
  async run(def: WorkflowDef, projectId: string): Promise<void> {
    const runId = getRunId(projectId);

    // 准备 RunNode 列表（供前端进度展示）
    const nodes = def.steps.flatMap((step, i) => {
      if (step.type === 'agents') {
        return [{
          id: `node_${def.id}_${i}_${uid()}`,
          workflowId: def.id,
          title: def.title,
          status: 'pending' as const,
          agentIds: step.agents,
          progress: 0,
        }] as RunNode[];
      }
      if (step.type === 'document') {
        return [{
          id: `node_${def.id}_doc_${i}_${uid()}`,
          workflowId: def.id,
          title: `生成${step.name}`,
          status: 'pending' as const,
          agentIds: [],
          progress: 0,
        }] as RunNode[];
      }
      if (step.type === 'meeting') {
        return [{
          id: `node_${def.id}_meet_${i}_${uid()}`,
          workflowId: def.id,
          title: '投委会讨论',
          status: 'pending' as const,
          agentIds: step.agents,
          progress: 0,
        }] as RunNode[];
      }
      if (step.type === 'synthesize') {
        return [{
          id: `node_${def.id}_syn_${i}_${uid()}`,
          workflowId: def.id,
          title: step.kind === 'memo' ? '生成投资待办事项' : '生成演示文稿',
          status: 'pending' as const,
          agentIds: [step.agent],
          progress: 0,
        }] as RunNode[];
      }
      return [] as RunNode[];
    });

    await eventHub.emit({ type: 'run.started', projectId, runId, nodes, at: now() });

    for (let i = 0; i < def.steps.length; i++) {
      const step = def.steps[i];
      const node = nodes[i];

      if (node) {
        await eventHub.emit({ type: 'node.started', projectId, runId, nodeId: node.id, agentIds: node.agentIds, at: now() });
      }

      await this.executeStep(step, projectId, runId);

      if (node) {
        await eventHub.emit({ type: 'node.completed', projectId, runId, nodeId: node.id, at: now() });
      }

      // 每个步骤完成后都刷新项目数据，确保雷达图和评分及时更新
      await refreshProject(projectId);
    }

    await eventHub.emit({ type: 'run.completed', projectId, runId, at: now() });
  }

  private async executeStep(step: WorkflowStep, projectId: string, runId: string): Promise<void> {
    if (step.type === 'agents') {
      await runAgentStep(step, projectId, runId, this.model, this.opts);
    } else if (step.type === 'meeting') {
      await runMeetingStep(step, projectId, this.model, this.opts);
    } else if (step.type === 'synthesize') {
      await runSynthesizeStep(step, projectId, runId, this.model, this.opts);
    } else if (step.type === 'document') {
      await runDocumentStep(step, projectId);
    } else if (step.type === 'workflow') {
      const subDef = WORKFLOW_DEF_MAP[step.workflowId];
      if (!subDef) {
        // eslint-disable-next-line no-console
        console.warn(`[runner] unknown sub-workflow: ${step.workflowId}`);
        return;
      }
      // 嵌套工作流：复用同一个 runId，递归跑各 step（不重发 run.started）
      await emitSystem(projectId, `▸ 开始：${subDef.title}`);
      for (const subStep of subDef.steps) {
        await this.executeStep(subStep, projectId, runId);
      }
      await emitSystem(projectId, `✓ 完成：${subDef.title}`);
    }
  }
}
