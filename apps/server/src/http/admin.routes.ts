/**
 * 运营后台 API（/api/admin/*）。全部经此接口读数据，绝不在库外另起进程（PGlite 单进程铁律）。
 * 鉴权：共享口令 ADMIN_TOKEN（X-Admin-Token 头）。未设置该 env → 整块禁用（403）。
 * 承载页面见 apps/server/admin.html（由 index.ts 在 /admin 静态托管）。
 */
import { Hono } from 'hono';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { db, schema, toReportDTO } from '../db';
import { grantCredits } from '../billing';
import { track } from '../analytics';
import { getOverview, getAccounts, getAccountDetail, getTimeseries, getConversationMessages, listInvites, createInvites, deleteInvite, getLatestOverviewRefs, getOpsHealth, getProjectTimeline } from '../analytics/admin';
import { storage } from '../storage';
import { exportDocuments } from '../export';

const app = new Hono();

/** 校验管理员口令；未设 ADMIN_TOKEN 一律 403 */
function checkToken(c: { req: { header: (k: string) => string | undefined } }): boolean {
  const token = process.env.ADMIN_TOKEN;
  return !!token && c.req.header('X-Admin-Token') === token;
}
const forbidden = { error: 'forbidden', code: 'FORBIDDEN' } as const;

// 登录：口令校验（前端拿它当密码，成功后把口令存起来，之后每次带 X-Admin-Token 头）
app.post('/login', async (c) => {
  const body = z.object({ token: z.string() }).safeParse(await c.req.json().catch(() => ({})));
  const token = process.env.ADMIN_TOKEN;
  if (!token) return c.json({ error: '后台未启用（未配置 ADMIN_TOKEN）', code: 'DISABLED' }, 403);
  if (!body.success || body.data.token !== token) return c.json({ error: '口令错误', code: 'INVALID' }, 401);
  return c.json({ ok: true });
});

// 顶部 KPI
app.get('/overview', async (c) => {
  if (!checkToken(c)) return c.json(forbidden, 403);
  return c.json(await getOverview());
});

// 运维数据：系统健康 + 外部依赖 + 余额 + 当前在跑
app.get('/ops/health', async (c) => {
  if (!checkToken(c)) return c.json(forbidden, 403);
  return c.json(await getOpsHealth());
});

// 账号下钻：某项目的运行时间线（合并 event_log + analytics，按级别过滤，倒序）
app.get('/projects/:pid/timeline', async (c) => {
  if (!checkToken(c)) return c.json(forbidden, 403);
  const level = c.req.query('level') || undefined;
  return c.json(await getProjectTimeline(c.req.param('pid'), { level }));
});

// 账号列表
app.get('/accounts', async (c) => {
  if (!checkToken(c)) return c.json(forbidden, 403);
  return c.json({ accounts: await getAccounts() });
});

// 单账号下钻
app.get('/accounts/:orgId', async (c) => {
  if (!checkToken(c)) return c.json(forbidden, 403);
  const detail = await getAccountDetail(c.req.param('orgId'));
  if (!detail) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  return c.json(detail);
});

// 某会话完整消息（按需加载）
app.get('/conversations/:cid/messages', async (c) => {
  if (!checkToken(c)) return c.json(forbidden, 403);
  return c.json({ messages: await getConversationMessages(c.req.param('cid')) });
});

// 下载上传原文件
app.get('/download/source/:sid', async (c) => {
  if (!checkToken(c)) return c.json(forbidden, 403);
  const [s] = await db.select().from(schema.sources).where(eq(schema.sources.id, c.req.param('sid'))).limit(1);
  if (!s?.storageKey) return c.json({ error: 'no file', code: 'NOT_FOUND' }, 404);
  const buf = await storage.get(s.storageKey);
  if (!buf) return c.json({ error: 'no file', code: 'NOT_FOUND' }, 404);
  c.header('Content-Type', 'application/octet-stream');
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(s.name)}`);
  return c.body(new Uint8Array(buf));
});

// 下载 AI 报告（PDF）
app.get('/download/report/:rid', async (c) => {
  if (!checkToken(c)) return c.json(forbidden, 403);
  const [r] = await db.select().from(schema.reports).where(eq(schema.reports.id, c.req.param('rid'))).limit(1);
  if (!r) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  const [proj] = await db.select({ name: schema.projects.name }).from(schema.projects).where(eq(schema.projects.id, r.projectId)).limit(1);
  const name = proj?.name ?? '项目';
  const { buffer, ext, mime } = await exportDocuments([toReportDTO(r)], 'pdf', name);
  c.header('Content-Type', mime);
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(`${name}-${r.title}.${ext}`)}`);
  return c.body(new Uint8Array(buffer));
});

// ── 邀请码管理 ──
// 列表 + 汇总（?status=all|available|used|expired&q=）
app.get('/invites', async (c) => {
  if (!checkToken(c)) return c.json(forbidden, 403);
  const status = (c.req.query('status') ?? 'all') as 'all' | 'available' | 'used' | 'expired';
  return c.json(await listInvites(status, c.req.query('q') ?? ''));
});

// 新增：批量生成（count）或手动指定（codes）
const createInviteSchema = z.object({
  count: z.number().int().min(1).max(200).optional(),
  codes: z.array(z.string()).optional(),
  note: z.string().max(60).optional(),
});
app.post('/invites', async (c) => {
  if (!checkToken(c)) return c.json(forbidden, 403);
  const body = createInviteSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!body.success) return c.json({ error: 'invalid input', code: 'BAD_REQUEST' }, 400);
  if (!body.data.count && !body.data.codes?.length) return c.json({ error: '请提供生成数量或指定邀请码', code: 'BAD_REQUEST' }, 400);
  const r = await createInvites(body.data);
  void track('admin.invites_created', { props: { created: r.created.length, requested: r.requested } });
  return c.json(r, 201);
});

// 删除未使用的邀请码
app.delete('/invites/:code', async (c) => {
  if (!checkToken(c)) return c.json(forbidden, 403);
  const res = await deleteInvite(c.req.param('code'));
  if (res === 'notfound') return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  if (res === 'used') return c.json({ error: '该邀请码已被使用，不可删除', code: 'USED' }, 409);
  return c.json({ ok: true });
});

// 调试：最近项目背调采用的外部来源
app.get('/overview-refs', async (c) => {
  if (!checkToken(c)) return c.json(forbidden, 403);
  return c.json(await getLatestOverviewRefs());
});

// 时序（近 N 天）
app.get('/timeseries', async (c) => {
  if (!checkToken(c)) return c.json(forbidden, 403);
  const days = Math.min(90, Math.max(7, Number(c.req.query('days') ?? 30)));
  return c.json({ series: await getTimeseries(days) });
});

// 充值（按邮箱加分）
const grantSchema = z.object({ email: z.string().email(), amount: z.number().int() });
app.post('/grant-credits', async (c) => {
  if (!checkToken(c)) return c.json(forbidden, 403);
  const body = grantSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!body.success) return c.json({ error: 'invalid input', code: 'BAD_REQUEST' }, 400);

  const [u] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, body.data.email)).limit(1);
  if (!u) return c.json({ error: 'user not found', code: 'NOT_FOUND' }, 404);
  const [s] = await db.select({ orgId: schema.staff.orgId }).from(schema.staff).where(eq(schema.staff.userId, u.id)).limit(1);
  if (!s) return c.json({ error: 'org not found', code: 'NOT_FOUND' }, 404);

  const balance = await grantCredits(s.orgId, body.data.amount, 'grant');
  void track('credits.granted', { orgId: s.orgId, userId: u.id, props: { amount: body.data.amount, by: 'admin' } });
  return c.json({ ok: true, orgId: s.orgId, balance });
});

export default app;
