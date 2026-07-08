import { Hono } from 'hono';
import { z } from 'zod';
import { and, eq, isNull } from 'drizzle-orm';
import { db, schema } from '../db';
import { config } from '../config';
import { requireAuth, hashPassword, verifyPassword } from '../auth';
import { uid } from '../lib';
import { reloadModel } from '../runtime/orchestrator';
import { getCredits, getLedger } from '../billing';
import { getInvestmentPrefs, setInvestmentPrefs } from '../runtime/prefs';
import { getSectors, setSectors } from '../runtime/sectors';
import { trackActions } from '../analytics';

const app = new Hono();
app.use('*', requireAuth);
app.use('*', trackActions);

// 赛道记忆（账号级）：读
app.get('/sectors', async (c) => {
  const { orgId } = c.get('auth');
  return c.json({ sectors: await getSectors(orgId) });
});

// 赛道记忆：覆盖保存（设置页管理）
const sectorsSchema = z.object({ sectors: z.array(z.string()) });
app.put('/sectors', async (c) => {
  const { orgId } = c.get('auth');
  const body = sectorsSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!body.success) return c.json({ error: 'invalid input', code: 'BAD_REQUEST' }, 400);
  return c.json({ sectors: await setSectors(orgId, body.data.sectors) });
});

// 投资偏好（账号级，纯 markdown）：读（未设置→默认模板）
app.get('/investment-prefs', async (c) => {
  const { orgId } = c.get('auth');
  return c.json({ markdown: await getInvestmentPrefs(orgId) });
});

// 投资偏好：保存
const prefsSchema = z.object({ markdown: z.string() });
app.put('/investment-prefs', async (c) => {
  const { orgId } = c.get('auth');
  const body = prefsSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!body.success) return c.json({ error: 'invalid input', code: 'BAD_REQUEST' }, 400);
  await setInvestmentPrefs(orgId, body.data.markdown);
  return c.json({ markdown: await getInvestmentPrefs(orgId) });
});

function pickString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

const fallbackMode = config.llm.provider === 'lm-studio' ? 'local' : 'cloud';

// 读个人资料（含机构名，供设置页回填）
app.get('/profile', async (c) => {
  const { sub, orgId } = c.get('auth');
  const [u] = await db.select().from(schema.users).where(eq(schema.users.id, sub)).limit(1);
  if (!u) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  const [org] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, orgId)).limit(1);
  return c.json({ name: u.name, email: u.email, role: u.role, avatar: u.avatar ?? '', orgName: org?.name ?? '' });
});

// 更新个人资料（名称 / 头像 / 机构名）；头像为 dataURL 或 URL，前端已压缩
const profileSchema = z.object({
  name: z.string().min(1),
  orgName: z.string().optional(),
  avatar: z.string().max(400_000).optional(),
  role: z.string().max(40).optional(),
});
app.put('/profile', async (c) => {
  const { sub, orgId } = c.get('auth');
  const body = profileSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!body.success) return c.json({ error: 'invalid input', code: 'BAD_REQUEST' }, 400);
  const { name, orgName, avatar, role } = body.data;
  const patch: { name: string; avatar?: string; role?: string } = { name: name.trim() };
  if (avatar && (avatar.startsWith('data:image/') || avatar.startsWith('http'))) patch.avatar = avatar;
  if (role !== undefined && role.trim()) patch.role = role.trim();
  await db.update(schema.users).set(patch).where(eq(schema.users.id, sub));
  if (orgName && orgName.trim()) {
    await db.update(schema.organizations).set({ name: orgName.trim() }).where(eq(schema.organizations.id, orgId));
  }
  const [u] = await db.select().from(schema.users).where(eq(schema.users.id, sub)).limit(1);
  const [org] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, orgId)).limit(1);
  return c.json({ user: { id: u.id, name: u.name, email: u.email, role: u.role, avatar: u.avatar ?? '', orgId }, orgName: org?.name ?? '' });
});

// 修改密码
const passwordSchema = z.object({ oldPassword: z.string().min(1), newPassword: z.string().min(4) });
app.put('/password', async (c) => {
  const { sub } = c.get('auth');
  const body = passwordSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!body.success) return c.json({ error: 'invalid input', code: 'BAD_REQUEST' }, 400);
  const [u] = await db.select().from(schema.users).where(eq(schema.users.id, sub)).limit(1);
  if (!u || !(await verifyPassword(body.data.oldPassword, u.passwordHash))) {
    return c.json({ error: '当前密码不正确', code: 'BAD_PASSWORD' }, 400);
  }
  await db.update(schema.users).set({ passwordHash: await hashPassword(body.data.newPassword) }).where(eq(schema.users.id, sub));
  return c.json({ ok: true });
});

// 积分：余额 + 流水明细
app.get('/credits', async (c) => {
  const { orgId } = c.get('auth');
  const [balance, ledger] = await Promise.all([getCredits(orgId), getLedger(orgId, 50)]);
  return c.json({
    balance,
    ledger: ledger.map((l) => ({
      id: l.id, delta: l.delta, reason: l.reason, balanceAfter: l.balanceAfter, createdAt: l.createdAt,
    })),
  });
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
