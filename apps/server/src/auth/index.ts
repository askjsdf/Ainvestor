import bcrypt from 'bcryptjs';
import { SignJWT, jwtVerify } from 'jose';
import type { MiddlewareHandler } from 'hono';
import { config } from '../config';
import { touchActive } from '../analytics';

const secret = new TextEncoder().encode(config.jwtSecret);

export async function hashPassword(pw: string): Promise<string> {
  return bcrypt.hash(pw, 10);
}
export async function verifyPassword(pw: string, hash: string): Promise<boolean> {
  return bcrypt.compare(pw, hash);
}

export interface JwtPayload {
  sub: string; // userId
  orgId: string;
  role: string;
}

export async function signToken(payload: JwtPayload, ttl: string): Promise<string> {
  return new SignJWT({ orgId: payload.orgId, role: payload.role })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(payload.sub)
    .setIssuedAt()
    .setExpirationTime(ttl)
    .sign(secret);
}

export async function signTokens(payload: JwtPayload) {
  return {
    accessToken: await signToken(payload, config.accessTtl),
    refreshToken: await signToken(payload, config.refreshTtl),
  };
}

export async function verifyToken(token: string): Promise<JwtPayload | null> {
  try {
    const { payload } = await jwtVerify(token, secret);
    return { sub: String(payload.sub), orgId: String(payload.orgId), role: String(payload.role) };
  } catch {
    return null;
  }
}

declare module 'hono' {
  interface ContextVariableMap {
    auth: JwtPayload;
  }
}

/** Bearer 鉴权中间件 */
export const requireAuth: MiddlewareHandler = async (c, next) => {
  const header = c.req.header('Authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  const payload = token ? await verifyToken(token) : null;
  if (!payload) return c.json({ error: 'unauthorized', code: 'UNAUTHORIZED' }, 401);
  c.set('auth', payload);
  if (payload.sub) touchActive(payload.sub); // 节流刷新活跃时间（DAU/留存）
  await next();
};
