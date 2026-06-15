import { Hono } from 'hono';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { db, schema } from '../db';
import { hashPassword, verifyPassword, signTokens, verifyToken, requireAuth } from '../auth';
import { uid } from '../lib';

const app = new Hono();

const loginSchema = z.object({ email: z.string().email(), password: z.string().min(1) });
const registerSchema = z.object({
  name: z.string().min(1),
  email: z.string().email(),
  password: z.string().min(4),
});

function userDTO(u: typeof schema.users.$inferSelect) {
  return { id: u.id, name: u.name, email: u.email, role: u.role, avatar: u.avatar, orgId: '' };
}

app.post('/login', async (c) => {
  const body = loginSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!body.success) return c.json({ error: 'invalid input', code: 'BAD_REQUEST' }, 400);

  const [u] = await db.select().from(schema.users).where(eq(schema.users.email, body.data.email)).limit(1);
  if (!u || !(await verifyPassword(body.data.password, u.passwordHash))) {
    return c.json({ error: '邮箱或密码错误', code: 'INVALID_CREDENTIALS' }, 401);
  }
  const [s] = await db.select().from(schema.staff).where(eq(schema.staff.userId, u.id)).limit(1);
  const orgId = s?.orgId ?? 'org1';
  const tokens = await signTokens({ sub: u.id, orgId, role: u.role });
  return c.json({ user: { ...userDTO(u), orgId }, ...tokens });
});

app.post('/register', async (c) => {
  const body = registerSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!body.success) return c.json({ error: 'invalid input', code: 'BAD_REQUEST' }, 400);

  const exists = await db.select().from(schema.users).where(eq(schema.users.email, body.data.email)).limit(1);
  if (exists.length) return c.json({ error: '邮箱已注册', code: 'EMAIL_TAKEN' }, 409);

  const userId = uid('u_');
  // 每个账号建独立机构，实现账号粒度隔离（orgId 即账号边界）；同 org 内未来可加多名 staff 组团队
  const orgId = uid('org_');
  await db.insert(schema.organizations).values({ id: orgId, name: `${body.data.name}的工作区`, type: 'VC' });
  await db.insert(schema.users).values({
    id: userId,
    name: body.data.name,
    email: body.data.email,
    passwordHash: await hashPassword(body.data.password),
    role: 'im',
    avatar: `https://api.dicebear.com/9.x/notionists/svg?seed=${encodeURIComponent(body.data.name)}&backgroundColor=c7d2fe`,
  });
  await db.insert(schema.staff).values({ id: uid(), orgId, userId, status: 'active' });
  const [u] = await db.select().from(schema.users).where(eq(schema.users.id, userId)).limit(1);
  const tokens = await signTokens({ sub: userId, orgId, role: 'im' });
  return c.json({ user: { ...userDTO(u), orgId }, ...tokens });
});

app.post('/refresh', async (c) => {
  const { refreshToken } = await c.req.json().catch(() => ({}));
  const payload = refreshToken ? await verifyToken(refreshToken) : null;
  if (!payload) return c.json({ error: 'invalid token', code: 'UNAUTHORIZED' }, 401);
  const tokens = await signTokens(payload);
  return c.json(tokens);
});

app.get('/me', requireAuth, async (c) => {
  const { sub, orgId } = c.get('auth');
  const [u] = await db.select().from(schema.users).where(eq(schema.users.id, sub)).limit(1);
  if (!u) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  return c.json({ user: { ...userDTO(u), orgId } });
});

export default app;
