import { Hono } from 'hono';
import { z } from 'zod';
import { projectOwnedBy } from '../db';
import { requireAuth } from '../auth';
import { runWorkflow, handleTeamMessage, handlePrivateMessage, handleCustomMessage, intervene, retryOverviewModule, advanceProjectStage, gotoProjectStage, redoStage, confirmResearch, replanResearch, confirmDueDiligenceRun, replanDueDiligence, redoDueDiligenceExpert, runFullPipeline, stopFullPipeline, stopRun } from '../runtime/orchestrator';
import type { AgentId, OverviewModuleKey } from '@ainvestor/shared';
import { hasCredits } from '../billing';
import { createCustomConversation } from '../runtime/conversations';
import { track, trackActions } from '../analytics';

const refsSchema = z.object({ sources: z.array(z.string()).optional(), reports: z.array(z.string()).optional() }).optional();

const app = new Hono();
app.use('*', requireAuth);
// 积分闸门：余额 < 5 时禁止一切动作（一刀切）
app.use('*', async (c, next) => {
  const { orgId, sub } = c.get('auth');
  if (!(await hasCredits(orgId))) {
    void track('credits.gate_blocked', { orgId, userId: sub, props: { path: c.req.path } }); // 想用没钱 = 充值信号
    return c.json({ error: '积分不足（余额少于 5），请联系客服充值', code: 'NO_CREDITS' }, 402);
  }
  await next();
});
app.use('*', trackActions);

const owns = async (projectId: string, orgId: string) => !!(await projectOwnedBy(projectId, orgId));

// 点固定流程按钮（异步执行，立即 202）
app.post('/projects/:id/workflows/:wid', async (c) => {
  const { orgId } = c.get('auth');
  const pid = c.req.param('id');
  if (!(await owns(pid, orgId))) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  void runWorkflow(pid, c.req.param('wid'));
  return c.json({ accepted: true }, 202);
});

// Deep research：计划卡「开始研究」——按确认的计划执行（plan 由前端回传）
const confirmSchema = z.object({
  plan: z.object({
    title: z.string().optional(),
    steps: z.array(z.object({ id: z.number().optional(), dimension: z.string().optional(), question: z.string().min(1), why: z.string().optional() })).min(1),
    sources: z.array(z.string()).optional(),
  }),
});
app.post('/projects/:id/research/confirm', async (c) => {
  const { orgId } = c.get('auth');
  const pid = c.req.param('id');
  if (!(await owns(pid, orgId))) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  const body = confirmSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!body.success) return c.json({ error: 'invalid input', code: 'BAD_REQUEST' }, 400);
  const steps = body.data.plan.steps.map((s, i) => ({ id: s.id ?? i + 1, dimension: s.dimension, question: s.question, why: s.why }));
  const plan = { title: body.data.plan.title ?? '', steps, sources: body.data.plan.sources ?? ['BP 资料', 'web 搜索'] };
  void confirmResearch(pid, plan);
  return c.json({ accepted: true }, 202);
});

// Deep research：计划卡「重新规划」——带用户调整意见重出计划
const replanSchema = z.object({ note: z.string().optional() });
app.post('/projects/:id/research/plan', async (c) => {
  const { orgId } = c.get('auth');
  const pid = c.req.param('id');
  if (!(await owns(pid, orgId))) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  const body = replanSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!body.success) return c.json({ error: 'invalid input', code: 'BAD_REQUEST' }, 400);
  void replanResearch(pid, body.data.note);
  return c.json({ accepted: true }, 202);
});

// 深度尽调「5 Tab 计划卡」：确认 5 份计划 → 顺序执行
const ddConfirmSchema = z.object({
  plans: z
    .array(
      z.object({
        agentId: z.string().min(1),
        plan: z.object({
          title: z.string().optional(),
          steps: z.array(z.object({ id: z.number().optional(), dimension: z.string().optional(), question: z.string().min(1), why: z.string().optional() })).min(1),
          sources: z.array(z.string()).optional(),
        }),
      }),
    )
    .min(1),
});
app.post('/projects/:id/duediligence/confirm', async (c) => {
  const { orgId } = c.get('auth');
  const pid = c.req.param('id');
  if (!(await owns(pid, orgId))) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  const body = ddConfirmSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!body.success) return c.json({ error: 'invalid input', code: 'BAD_REQUEST' }, 400);
  const confirmed = body.data.plans.map((p) => ({
    agentId: p.agentId as AgentId,
    plan: {
      title: p.plan.title ?? '',
      steps: p.plan.steps.map((s, i) => ({ id: s.id ?? i + 1, dimension: s.dimension, question: s.question, why: s.why })),
      sources: p.plan.sources ?? ['BP 资料', 'web 搜索'],
    },
  }));
  void confirmDueDiligenceRun(pid, confirmed);
  return c.json({ accepted: true }, 202);
});

// 深度尽调「5 Tab 计划卡」：带调整意见重新规划 5 份计划
app.post('/projects/:id/duediligence/replan', async (c) => {
  const { orgId } = c.get('auth');
  const pid = c.req.param('id');
  if (!(await owns(pid, orgId))) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  const body = replanSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!body.success) return c.json({ error: 'invalid input', code: 'BAD_REQUEST' }, 400);
  void replanDueDiligence(pid, body.data.note);
  return c.json({ accepted: true }, 202);
});

// 深度尽调：单独重做某一位专家（走单阶段计划卡，续版本）
app.post('/projects/:id/duediligence/redo/:agentId', async (c) => {
  const { orgId } = c.get('auth');
  const pid = c.req.param('id');
  if (!(await owns(pid, orgId))) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  void redoDueDiligenceExpert(pid, c.req.param('agentId') as AgentId);
  return c.json({ accepted: true }, 202);
});

// 一键全流程：从当前阶段起自动跑到最后
app.post('/projects/:id/pipeline/full', async (c) => {
  const { orgId } = c.get('auth');
  const pid = c.req.param('id');
  if (!(await owns(pid, orgId))) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  void runFullPipeline(pid);
  return c.json({ accepted: true }, 202);
});

// 一键全流程：停止（当前阶段跑完后停下）
app.post('/projects/:id/pipeline/stop', async (c) => {
  const { orgId } = c.get('auth');
  const pid = c.req.param('id');
  if (!(await owns(pid, orgId))) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  stopFullPipeline(pid);
  return c.json({ ok: true });
});

// 单阶段：停止当前运行（中断在途分析，发终态、释放锁 → 用户可重试，不必废弃项目）
app.post('/projects/:id/run/stop', async (c) => {
  const { orgId } = c.get('auth');
  const pid = c.req.param('id');
  if (!(await owns(pid, orgId))) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  stopRun(pid);
  return c.json({ ok: true });
});

// 固定流程：进入下一步（游标前进；需当前阶段已有产物）
app.post('/projects/:id/advance', async (c) => {
  const { orgId } = c.get('auth');
  const pid = c.req.param('id');
  if (!(await owns(pid, orgId))) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  void advanceProjectStage(pid);
  return c.json({ accepted: true }, 202);
});

// 固定流程：回到某更早阶段（游标后退，后续阶段重新锁定）
app.post('/projects/:id/stage/:target', async (c) => {
  const { orgId } = c.get('auth');
  const pid = c.req.param('id');
  if (!(await owns(pid, orgId))) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  void gotoProjectStage(pid, c.req.param('target'));
  return c.json({ accepted: true }, 202);
});

// 固定流程：仅重新生成本阶段报告（就地续版本，不回退游标、不动下游）
app.post('/projects/:id/stage/:target/redo', async (c) => {
  const { orgId } = c.get('auth');
  const pid = c.req.param('id');
  if (!(await owns(pid, orgId))) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  void redoStage(pid, c.req.param('target'));
  return c.json({ accepted: true }, 202);
});

// 项目总览：单模块重试/更新（异步，立即 202）
app.post('/projects/:id/overview/modules/:key/retry', async (c) => {
  const { orgId } = c.get('auth');
  const pid = c.req.param('id');
  if (!(await owns(pid, orgId))) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  void retryOverviewModule(pid, c.req.param('key') as OverviewModuleKey);
  return c.json({ accepted: true }, 202);
});

// 团队群聊：无 @ 或 @总监 → 总监决策；@专家 → 该专家在群里直接答
const teamMsgSchema = z.object({ text: z.string().min(1), mentions: z.array(z.string()).optional(), refs: refsSchema });
app.post('/projects/:id/team/messages', async (c) => {
  const { orgId } = c.get('auth');
  const pid = c.req.param('id');
  if (!(await owns(pid, orgId))) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  const body = teamMsgSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!body.success) return c.json({ error: 'invalid input', code: 'BAD_REQUEST' }, 400);
  void handleTeamMessage(pid, body.data.text, (body.data.mentions ?? []) as AgentId[], body.data.refs);
  return c.json({ accepted: true }, 202);
});

// 用户介入
const interSchema = z.object({
  kind: z.enum(['resolve_blocker', 'pause', 'resume', 'terminate', 'rerun_node']),
  payload: z.record(z.unknown()).optional(),
});
app.post('/projects/:id/interventions', async (c) => {
  const { orgId } = c.get('auth');
  const pid = c.req.param('id');
  if (!(await owns(pid, orgId))) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  const body = interSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!body.success) return c.json({ error: 'invalid input', code: 'BAD_REQUEST' }, 400);
  await intervene({ kind: body.data.kind, projectId: pid, payload: body.data.payload });
  return c.json({ ok: true });
});

// 专家私聊（独立上下文、多轮记忆，不触发工作流）
const privateMsgSchema = z.object({ text: z.string().min(1), refs: refsSchema });
app.post('/projects/:id/private/:agentId/messages', async (c) => {
  const { orgId } = c.get('auth');
  const pid = c.req.param('id');
  if (!(await owns(pid, orgId))) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  const body = privateMsgSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!body.success) return c.json({ error: 'invalid input', code: 'BAD_REQUEST' }, 400);
  void handlePrivateMessage(pid, c.req.param('agentId') as AgentId, body.data.text, body.data.refs);
  return c.json({ accepted: true }, 202);
});

// 自定义群聊：新建（用户拉若干专家开新对话）
const createConvSchema = z.object({ title: z.string().optional(), members: z.array(z.string()).min(1) });
app.post('/projects/:id/conversations', async (c) => {
  const { orgId } = c.get('auth');
  const pid = c.req.param('id');
  if (!(await owns(pid, orgId))) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  const body = createConvSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!body.success) return c.json({ error: 'invalid input', code: 'BAD_REQUEST' }, 400);
  const conv = await createCustomConversation(pid, body.data.title ?? '', body.data.members as AgentId[]);
  return c.json(conv, 201);
});

// 自定义群聊：发言（不 @ → 全体成员依次答；@ → 仅被 @ 的成员）
const customMsgSchema = z.object({ text: z.string().min(1), mentions: z.array(z.string()).optional(), refs: refsSchema });
app.post('/projects/:id/conversations/:cid/messages', async (c) => {
  const { orgId } = c.get('auth');
  const pid = c.req.param('id');
  if (!(await owns(pid, orgId))) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  const body = customMsgSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!body.success) return c.json({ error: 'invalid input', code: 'BAD_REQUEST' }, 400);
  void handleCustomMessage(pid, c.req.param('cid'), body.data.text, (body.data.mentions ?? []) as AgentId[], body.data.refs);
  return c.json({ accepted: true }, 202);
});

export default app;
