import { Hono } from 'hono';
import { z } from 'zod';
import { and, eq, isNull } from 'drizzle-orm';
import { db, schema } from '../db';
import { config } from '../config';
import { requireAuth } from '../auth';
import { uid } from '../lib';
import { reloadModel } from '../runtime/orchestrator';

const app = new Hono();
app.use('*', requireAuth);

function pickString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

const fallbackMode = config.llm.provider === 'lm-studio' ? 'local' : 'cloud';

// 个人资料
const profileSchema = z.object({ name: z.string().min(1) });
app.put('/profile', async (c) => {
  const { sub, orgId } = c.get('auth');
  const body = profileSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!body.success) return c.json({ error: 'invalid input', code: 'BAD_REQUEST' }, 400);
  await db.update(schema.users).set({ name: body.data.name }).where(eq(schema.users.id, sub));
  const [u] = await db.select().from(schema.users).where(eq(schema.users.id, sub)).limit(1);
  return c.json({ user: { id: u.id, name: u.name, email: u.email, role: u.role, avatar: u.avatar, orgId } });
});

// 机构默认模型配置（agent_id = null）
app.get('/model', async (c) => {
  const { orgId } = c.get('auth');
  const [cfg] = await db
    .select()
    .from(schema.agentConfigs)
    .where(and(eq(schema.agentConfigs.orgId, orgId), isNull(schema.agentConfigs.agentId)))
    .limit(1);
  const settings = (cfg?.settings ?? {}) as Record<string, unknown>;
  if (!cfg) {
    return c.json({
      provider: config.llm.provider,
      model: config.llm.model,
      mode: fallbackMode,
      apiKey: config.llm.apiKey,
      baseUrl: config.llm.baseURL,
      baseURL: config.llm.baseURL,
    });
  }
  const baseUrl = pickString(settings.baseUrl ?? settings.baseURL) || config.llm.baseURL;
  return c.json({
    provider: cfg.provider,
    model: cfg.model,
    mode: pickString(settings.mode) || fallbackMode,
    apiKey: pickString(settings.apiKey),
    baseUrl,
    baseURL: baseUrl,
  });
});

const modelSchema = z.object({
  mode: z.enum(['cloud', 'local']),
  provider: z.string(),
  model: z.string(),
  apiKey: z.string().optional(),
  baseUrl: z.string().optional(),
  baseURL: z.string().optional(),
});
app.put('/model', async (c) => {
  const { orgId } = c.get('auth');
  const body = modelSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!body.success) return c.json({ error: 'invalid input', code: 'BAD_REQUEST' }, 400);
  const { mode, provider, model, apiKey = '' } = body.data;
  const baseUrl = pickString(body.data.baseUrl || body.data.baseURL);

  const [existing] = await db
    .select()
    .from(schema.agentConfigs)
    .where(and(eq(schema.agentConfigs.orgId, orgId), isNull(schema.agentConfigs.agentId)))
    .limit(1);
  const settings = { mode, apiKey, baseUrl };
  if (existing) {
    await db
      .update(schema.agentConfigs)
      .set({ provider, model, settings })
      .where(eq(schema.agentConfigs.id, existing.id));
  } else {
    await db.insert(schema.agentConfigs).values({ id: uid(), orgId, agentId: null, provider, model, settings });
  }

  // 热切换：立即生效，无需重启服务
  reloadModel({ provider, model, apiKey, baseURL: baseUrl });
  return c.json({ ok: true });
});

export default app;
