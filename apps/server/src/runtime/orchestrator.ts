/**
 * orchestrator.ts — 薄层入口。
 * 所有工作流执行委托给 WorkflowRunner；
 * 命令栏由 Director Agent 决策后再委托给 runner；
 * 本文件只做"接收 → 分发 → 广播旁白"三件事。
 */
import { and, eq } from 'drizzle-orm';
import {
  WORKFLOW_DEF_MAP,
  teamConversationId,
  type AgentId,
  type Intervention,
  type ChatMessage,
  type WorkflowDef,
  type WorkflowStep,
} from '@ainvestor/shared';
import { createModel, directorPlan, directorKeywordFallback, runAgentReport, decideAgentAction, generateFactCard, type ComposedStep, type DirectorPlan, type AgentAction } from '@ainvestor/agents';
import { eventHub } from '../events/hub';
import { db, schema } from '../db';
import { config } from '../config';
import { uid } from '../lib';
import { WorkflowRunner, type RunnerOpts } from './runner';
import { ensureTeamConversation, ensurePrivateConversation } from './conversations';
import { buildProjectContext, loadSourcesText, loadRefsText } from './context';

// ─── 初始化 & 热切换 ───────────────────────────────────────────────────────────

const DEFAULT_LOCAL_BASE_URL = 'http://127.0.0.1:1234/v1';

function isLocalBase(baseURL: string, provider: string): boolean {
  const url = baseURL || (provider === 'lm-studio' ? DEFAULT_LOCAL_BASE_URL : '');
  return provider === 'lm-studio' || /localhost|127\.0\.0\.1|0\.0\.0\.0/.test(url);
}

function makeOpts(baseURL: string, provider: string): RunnerOpts {
  const isLocal = isLocalBase(baseURL, provider);
  return {
    parallel: true, // 允许所有模型并行调用（尽调已改为顺序执行，此配置影响其他工作流）
    maxParallel: isLocal ? 1 : 10, // 本地模型建议串行，避免排队超时
    maxTokens: isLocal ? 8000 : 22000, // 本地模型输出上限先设 8000，减少单轮生成长度与单次阻塞时间
  };
}

let _model = createModel(config.llm);
let _runner = new WorkflowRunner(_model, makeOpts(config.llm.baseURL, config.llm.provider));
// eslint-disable-next-line no-console
console.log(`[orchestrator] LLM = ${_model ? config.llm.provider + ':' + config.llm.model : 'MOCK(无 LLM)'}`);

/** 运行时热切换模型（设置页保存后立即生效，无需重启） */
export function reloadModel(cfg: { provider: string; model: string; apiKey: string; baseURL: string }) {
  const opts = makeOpts(cfg.baseURL, cfg.provider);
  _model = createModel(cfg);
  _runner = new WorkflowRunner(_model, opts);
  // eslint-disable-next-line no-console
  console.log(`[orchestrator] 模型已切换 → ${cfg.provider}:${cfg.model} | local=${!opts.parallel} maxTokens=${opts.maxTokens}`);
}

/** 每个项目同时只能跑一个工作流（防重叠） */
const busy = new Set<string>();

// ─── 工具函数 ──────────────────────────────────────────────────────────────────

const now = () => new Date().toISOString();

/** 某 agent 在指定会话里"流式发言"（伪流式：整段生成后切片下发） */
async function streamAgentMessage(
  projectId: string,
  conversationId: string,
  agentId: AgentId,
  text: string,
) {
  const msg: ChatMessage = {
    id: uid(), projectId, conversationId, authorType: 'agent', agentId,
    content: '', streaming: true, createdAt: now(),
  };
  await eventHub.emit({ type: 'chat.message', projectId, message: msg, at: now() });
  await eventHub.emit({ type: 'agent.status', projectId, agentId, status: 'speaking', latestOutput: '回应中…', conversationId, at: now() });

  for (let i = 0; i < text.length; i += 8) {
    await eventHub.emit({
      type: 'agent.token', projectId, agentId,
      targetId: msg.id, target: 'chat', conversationId, delta: text.slice(i, i + 8), at: now(),
    });
    await new Promise((r) => setTimeout(r, 25));
  }
  await eventHub.emit({ type: 'chat.message', projectId, message: { ...msg, content: text, streaming: false }, at: now() });
  await eventHub.emit({ type: 'agent.status', projectId, agentId, status: 'idle', latestOutput: '团队就绪', conversationId, at: now() });
}

// ─── 对外 API ──────────────────────────────────────────────────────────────────

/** 右侧按钮触发固定工作流 */
export async function runWorkflow(projectId: string, workflowId: string): Promise<void> {
  if (busy.has(projectId)) {
    const msg: ChatMessage = { id: uid(), projectId, conversationId: teamConversationId(projectId), authorType: 'system', content: 'AInvestor正在处理上一项任务，请稍候…', createdAt: now() };
    await eventHub.emit({ type: 'chat.message', projectId, message: msg, at: now() });
    return;
  }
  const def = WORKFLOW_DEF_MAP[workflowId];
  if (!def) return;
  busy.add(projectId);
  try {
    await _runner.run(def, projectId);
  } finally {
    busy.delete(projectId);
  }
}


// ─── 团队群聊 ────────────────────────────────────────────────────────────────

/**
 * 团队群聊消息入口。
 * - 无 @ 或 @总监 → 总监决策（聊天 / 编排工作流 / 派活）
 * - @某专家 → 该专家在群里直接回答（带共享上下文，不触发工作流）
 */
export async function handleTeamMessage(
  projectId: string,
  text: string,
  mentions: AgentId[] = [],
  refs?: { sources?: string[]; reports?: string[] },
): Promise<void> {
  const convId = await ensureTeamConversation(projectId);
  const refsText = await loadRefsText(projectId, refs);

  // 用户消息入群（正文带引用标注，便于回看；完整引用内容只喂模型不入库）
  const refNote = refsText ? `\n（引用了 ${(refs?.sources?.length ?? 0) + (refs?.reports?.length ?? 0)} 个文件）` : '';
  const userMsg: ChatMessage = {
    id: uid(), projectId, conversationId: convId, authorType: 'user',
    mentions: mentions.length ? mentions : undefined, content: text + refNote, createdAt: now(),
  };
  await eventHub.emit({ type: 'chat.message', projectId, message: userMsg, at: now() });

  const directorTargeted = mentions.length === 0 || mentions.includes('investment_director');
  const experts = mentions.filter((m) => m !== 'investment_director');

  // @ 的专家各自在群里回答（共享上下文，不触发流程）
  for (const agentId of experts) {
    await expertReplyInTeam(projectId, convId, agentId, text, refsText);
  }

  // 无 @ 或 @总监：总监决策
  if (directorTargeted) {
    await directorTurn(projectId, convId, text, refsText);
  }
}

/** 总监一轮：理解意图 → 旁白 → 必要时编排工作流（仅总监有此权限） */
async function directorTurn(projectId: string, convId: string, text: string, refsText = ''): Promise<void> {
  await eventHub.emit({ type: 'agent.status', projectId, agentId: 'investment_director', status: 'thinking', latestOutput: '理解意图…', conversationId: convId, at: now() });

  let plan: DirectorPlan;
  if (_model) {
    try {
      const cx = await buildProjectContext({ projectId, conversationId: convId });
      plan = await directorPlan(_model, {
        command: refsText ? `${text}\n\n# 用户引用的内容\n${refsText}` : text,
        projectName: cx.project.name || '本项目',
        projectDesc: cx.project.description,
        factCard: cx.factCard,
        sourcesText: cx.sourcesText,
        reportsText: cx.reportsText,
        historyText: cx.historyText,
      });
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[orchestrator] directorPlan failed:', err);
      plan = directorKeywordFallback(text);
    }
  } else {
    plan = directorKeywordFallback(text);
  }

  // 旁白（流式）入群
  await streamAgentMessage(projectId, convId, 'investment_director', plan.narration);

  if (busy.has(projectId)) return;

  // 动态编排优先；否则触发内置工作流
  const def = plan.compose?.length
    ? composeToWorkflowDef(plan.compose)
    : plan.workflowId
      ? WORKFLOW_DEF_MAP[plan.workflowId]
      : undefined;
  if (def) {
    busy.add(projectId);
    try {
      await _runner.run(def, projectId);
    } finally {
      busy.delete(projectId);
    }
  }
}

/** 把总监的动态编排步骤转成一个临时 WorkflowDef（复用 WorkflowRunner 执行） */
function composeToWorkflowDef(compose: ComposedStep[]): WorkflowDef {
  const seenAgents: AgentId[] = [];
  const steps: WorkflowStep[] = compose.map((c) => {
    // 后续步骤可读到此前步骤所有专家的报告（fan-in），实现真协作
    const inputs: Array<'sources' | AgentId> = ['sources', ...seenAgents];
    seenAgents.push(...c.agents);
    if (c.mode === 'meeting') {
      return { type: 'meeting', agents: c.agents, topic: c.focus, inputs };
    }
    return { type: 'agents', agents: c.agents, parallel: c.parallel ?? false, inputs, focus: c.focus };
  });
  const agentIds = [...new Set(compose.flatMap((c) => c.agents))];
  return {
    id: `dyn_${uid()}`,
    title: '总监定制分析',
    desc: '投资总监根据你的任务临时编排',
    category: 'analysis',
    icon: 'Sparkles',
    steps,
    agentIds,
  };
}

/** 取某专家在本项目的现有文档（最新版），供 AI 判断 supersedes */
async function loadAgentDocs(projectId: string, agentId: AgentId) {
  const rows = await db
    .select({ id: schema.reports.id, title: schema.reports.title, version: schema.reports.version, lineageId: schema.reports.lineageId })
    .from(schema.reports)
    .where(
      and(
        eq(schema.reports.projectId, projectId),
        eq(schema.reports.agentId, agentId),
        eq(schema.reports.isLatest, true),
        eq(schema.reports.status, 'ready'),
      ),
    );
  return rows;
}

/** 由聊天驱动产出一份报告（自定义标题/侧重；supersedes 时续版本）。document 落入产出物筐 */
async function produceReportFromChat(
  projectId: string,
  convId: string,
  agentId: AgentId,
  action: Extract<AgentAction, { kind: 'write_report' }>,
): Promise<void> {
  if (!_model) return;
  const cx = await buildProjectContext({ projectId });
  if (!cx.proj) return;

  // 解析版本归属：supersedesId → 该文档的 lineageId（续版本）
  let lineageId: string | undefined;
  if (action.supersedesId) {
    const [prev] = await db
      .select({ lineageId: schema.reports.lineageId })
      .from(schema.reports)
      .where(and(eq(schema.reports.id, action.supersedesId), eq(schema.reports.projectId, projectId)))
      .limit(1);
    lineageId = prev?.lineageId ?? undefined;
  }

  await streamAgentMessage(projectId, convId, agentId, `好的，我来撰写《${action.title}》${action.supersedesId ? '（在原报告上优化）' : ''}，稍候在右侧产出物查看。`);
  try {
    await runAgentReport(
      {
        agentId, projectId, runId: `chat_${uid()}`,
        project: cx.project,
        sourcesText: cx.sourcesText,
        upstream: [],
        factCard: cx.factCard,
        title: action.title,
        focus: action.focus,
        lineageId,
        emit: (e) => eventHub.emit(e),
      },
      _model,
    );
  } catch (err) {
    console.error('[orchestrator] produceReportFromChat failed:', err);
    await streamAgentMessage(projectId, convId, agentId, '抱歉，撰写报告时出错了。');
  }
}

/** 某专家被 @ 后在团队群聊里自主响应：决定 直接回答 还是 产出/优化报告 */
async function expertReplyInTeam(
  projectId: string,
  convId: string,
  agentId: AgentId,
  userText: string,
  refsText = '',
): Promise<void> {
  if (!_model) {
    await streamAgentMessage(projectId, convId, agentId, '系统未配置 LLM 模型，暂时无法回答。');
    return;
  }
  const cx = await buildProjectContext({ projectId, conversationId: convId });
  if (!cx.proj) return;
  const existingDocs = await loadAgentDocs(projectId, agentId);

  await eventHub.emit({ type: 'agent.status', projectId, agentId, status: 'thinking', latestOutput: '思考中…', conversationId: convId, at: now() });
  try {
    const action = await decideAgentAction(
      {
        agentId,
        project: cx.project,
        sourcesText: cx.sourcesText,
        reportsText: cx.reportsText,
        factCard: cx.factCard,
        userMessage: refsText ? `${userText}\n\n# 用户引用的内容\n${refsText}` : userText,
        history: cx.historyText,
        existingDocs,
      },
      _model,
    );
    if (action.kind === 'write_report') {
      await produceReportFromChat(projectId, convId, agentId, action);
    } else {
      await streamAgentMessage(projectId, convId, agentId, action.text);
    }
  } catch (err) {
    console.error('[orchestrator] expertReplyInTeam failed:', err);
    await streamAgentMessage(projectId, convId, agentId, '抱歉，回答时出错了。');
  }
}

/** 资料变更后重建"项目档案卡"，并在描述为空时回填一句话定位（上传资料后异步触发） */
export async function refreshFactCard(projectId: string): Promise<void> {
  if (!_model) return;
  const sources = await loadSourcesText(projectId);
  if (!sources) return;
  const [proj] = await db.select().from(schema.projects).where(eq(schema.projects.id, projectId)).limit(1);
  if (!proj) return;
  try {
    const card = await generateFactCard(_model, { projectName: proj.name, sourcesText: sources });
    if (!card) return;
    const patch: { factCard: string; updatedAt: Date; description?: string } = { factCard: card, updatedAt: new Date() };
    // description 为空/过短时，用事实卡的"一句话定位"回填
    if (!proj.description || proj.description.trim().length < 8) {
      const lines = card.split('\n');
      const linerRaw = lines.find((l) => l.includes('一句话定位')) ?? lines.find((l) => l.trim()) ?? '';
      const oneLiner = linerRaw.replace(/^.*?一句话定位[:：]\s*/, '').replace(/[#*>`-]/g, '').trim();
      if (oneLiner) patch.description = oneLiner.slice(0, 200);
    }
    await db.update(schema.projects).set(patch).where(eq(schema.projects.id, projectId));
  } catch (err) {
    console.error('[orchestrator] refreshFactCard failed:', err);
  }
}

/** 用户介入（HITL） */
export async function intervene(i: Intervention): Promise<void> {
  if (i.kind === 'resolve_blocker') {
    const blockerId = i.payload?.blockerId as string | undefined;
    if (blockerId) await eventHub.emit({ type: 'blocker.resolved', projectId: i.projectId, blockerId, at: now() });
  }
}

// ─── 专家私聊 ────────────────────────────────────────────────────────────────

/**
 * 与指定专家私聊（独立上下文，多轮记忆）。
 * 上下文 = 项目资料 + 本私聊历史 + 该专家自己的报告。不涉及工作流、不派活。
 */
export async function handlePrivateMessage(
  projectId: string,
  agentId: AgentId,
  text: string,
  refs?: { sources?: string[]; reports?: string[] },
): Promise<void> {
  const convId = await ensurePrivateConversation(projectId, agentId);
  const refsText = await loadRefsText(projectId, refs);

  if (!_model) {
    const msg: ChatMessage = { id: uid(), projectId, conversationId: convId, authorType: 'system', content: '系统未配置 LLM 模型', createdAt: now() };
    await eventHub.emit({ type: 'chat.message', projectId, message: msg, at: now() });
    return;
  }

  // 先构建上下文（历史=此前私聊，不含本条），再把用户消息入私聊
  const cx = await buildProjectContext({ projectId, conversationId: convId });
  if (!cx.proj) return;
  const refNote = refsText ? `\n（引用了 ${(refs?.sources?.length ?? 0) + (refs?.reports?.length ?? 0)} 个文件）` : '';
  const userMsg: ChatMessage = { id: uid(), projectId, conversationId: convId, authorType: 'user', content: text + refNote, createdAt: now() };
  await eventHub.emit({ type: 'chat.message', projectId, message: userMsg, at: now() });

  const existingDocs = await loadAgentDocs(projectId, agentId);

  await eventHub.emit({ type: 'agent.status', projectId, agentId, status: 'thinking', latestOutput: '思考中…', conversationId: convId, at: now() });
  try {
    // 私聊里也可自主决定：回答 还是 应求产出/优化文档
    const action = await decideAgentAction(
      {
        agentId,
        project: cx.project,
        sourcesText: cx.sourcesText,
        reportsText: cx.reportsText,
        factCard: cx.factCard,
        userMessage: refsText ? `${text}\n\n# 用户引用的内容\n${refsText}` : text,
        history: cx.historyText,
        existingDocs,
      },
      _model,
    );
    if (action.kind === 'write_report') {
      await produceReportFromChat(projectId, convId, agentId, action);
    } else {
      await streamAgentMessage(projectId, convId, agentId, action.text);
    }
  } catch (err) {
    console.error('[orchestrator] handlePrivateMessage failed:', err);
    await streamAgentMessage(projectId, convId, agentId, '抱歉，对话过程中出错了。');
  }
}
