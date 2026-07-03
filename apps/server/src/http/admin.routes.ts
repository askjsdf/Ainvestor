/**
 * 后台手动加分（充值）。在运行中的服务内调用（PGlite 单进程，不能另起脚本开同一库）。
 * 用共享密钥 ADMIN_TOKEN 保护；未设置该环境变量则整体禁用。
 * 用法：curl -X POST .../api/admin/grant-credits -H "X-Admin-Token: xxx" -d '{"email":"a@b.com","amount":500}'
 */
import { Hono } from 'hono';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { db, schema } from '../db';
import { grantCredits } from '../billing';

const app = new Hono();

const bodySchema = z.object({ email: z.string().email(), amount: z.number().int() });
app.post('/grant-credits', async (c) => {
  const token = process.env.ADMIN_TOKEN;
  if (!token || c.req.header('X-Admin-Token') !== token) return c.json({ error: 'forbidden', code: 'FORBIDDEN' }, 403);
  const body = bodySchema.safeParse(await c.req.json().catch(() => ({})));
  if (!body.success) return c.json({ error: 'invalid input', code: 'BAD_REQUEST' }, 400);

  const [u] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, body.data.email)).limit(1);
  if (!u) return c.json({ error: 'user not found', code: 'NOT_FOUND' }, 404);
  const [s] = await db.select({ orgId: schema.staff.orgId }).from(schema.staff).where(eq(schema.staff.userId, u.id)).limit(1);
  if (!s) return c.json({ error: 'org not found', code: 'NOT_FOUND' }, 404);

  const balance = await grantCredits(s.orgId, body.data.amount, 'grant');
  return c.json({ ok: true, orgId: s.orgId, balance });
});

export default app;
