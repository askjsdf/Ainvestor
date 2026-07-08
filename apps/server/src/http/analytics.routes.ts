/**
 * 前端行为埋点上报（/api/analytics）。鉴权后批量落 analytics_events（source='web'）。
 * 仅记 UI 意图类（页面浏览/Tab 切换/看报告/进知识库等），业务动作由服务端埋点为准。
 */
import { Hono } from 'hono';
import { z } from 'zod';
import { requireAuth } from '../auth';
import { track } from '../analytics';

const app = new Hono();
app.use('*', requireAuth);

const eventSchema = z.object({
  event: z.string().min(1).max(64),
  projectId: z.string().optional(),
  sessionId: z.string().optional(),
  props: z.record(z.unknown()).optional(),
});
const batchSchema = z.object({ events: z.array(eventSchema).max(50) });

app.post('/', async (c) => {
  const { orgId, sub } = c.get('auth');
  const body = batchSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!body.success) return c.json({ error: 'invalid input', code: 'BAD_REQUEST' }, 400);
  for (const e of body.data.events) {
    void track(e.event, {
      orgId, userId: sub, projectId: e.projectId, source: 'web',
      props: { ...(e.props ?? {}), sessionId: e.sessionId },
    });
  }
  return c.json({ ok: true, n: body.data.events.length });
});

export default app;
