import { Hono } from 'hono';
import { z } from 'zod';
import { and, eq } from 'drizzle-orm';
import { db, schema } from '../db';
import { requireAuth } from '../auth';
import { runWorkflow, handleTeamMessage, handlePrivateMessage, intervene } from '../runtime/orchestrator';
import type { AgentId } from '@ainvestor/shared';

const refsSchema = z.object({ sources: z.array(z.string()).optional(), reports: z.array(z.string()).optional() }).optional();

const app = new Hono();
app.use('*', requireAuth);

async function owns(projectId: string, orgId: string) {
  const [p] = await db
    .select({ id: schema.projects.id })
    .from(schema.projects)
    .where(and(eq(schema.projects.id, projectId), eq(schema.projects.orgId, orgId)))
    .limit(1);
  return !!p;
}

// 点固定流程按钮（异步执行，立即 202）
app.post('/projects/:id/workflows/:wid', async (c) => {
  const { orgId } = c.get('auth');
  const pid = c.req.param('id');
  if (!(await owns(pid, orgId))) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  void runWorkflow(pid, c.req.param('wid'));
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

export default app;
