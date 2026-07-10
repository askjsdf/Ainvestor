/**
 * 用户行为埋点：服务端为主。track() 写入 analytics_events；touchActive() 节流刷新 lastActiveAt。
 * 核心聚合指标多从业务表派生（见 admin.ts），这里只记「表里没有」的行为/摩擦事件。
 */
import type { MiddlewareHandler } from 'hono';
import { eq } from 'drizzle-orm';
import { db, schema } from '../db';
import { uid } from '../lib';

export interface TrackOpts {
  orgId?: string;
  userId?: string;
  projectId?: string;
  source?: 'server' | 'web';
  props?: Record<string, unknown>;
}

/** 记一条埋点事件（吞异常，绝不影响主流程） */
export async function track(event: string, opts: TrackOpts = {}): Promise<void> {
  try {
    await db.insert(schema.analyticsEvents).values({
      id: uid('ev_'),
      event,
      orgId: opts.orgId ?? null,
      userId: opts.userId ?? null,
      projectId: opts.projectId ?? null,
      source: opts.source ?? 'server',
      props: opts.props ?? null,
    });
  } catch (e) {
    console.warn('[analytics] track failed:', (e as Error).message);
  }
}

// 节流：同一用户 60s 内只写一次 lastActiveAt，避免每个请求都打库
const lastTouch = new Map<string, number>();
const TOUCH_GAP_MS = 60_000;

// ─── 服务端动作自动埋点中间件 ─────────────────────────────────────────────
// 路由(routePath, 已去挂载前缀) → 友好事件名。未命中则记 action:METHOD path（仍进时间线）。
const ACTION_MAP: Record<string, string> = {
  'POST /projects': 'project.created',
  'PATCH /projects/:id': 'project.renamed',
  'DELETE /projects/:id': 'project.deleted',
  'POST /projects/:id/sources': 'source.uploaded',
  'DELETE /projects/:id/sources/:sid': 'source.deleted',
  'POST /projects/:id/workflows/:wid': 'workflow.started',
  'POST /projects/:id/research/confirm': 'research.confirmed',
  'POST /projects/:id/research/plan': 'research.replanned',
  'POST /projects/:id/duediligence/confirm': 'dd.confirmed',
  'POST /projects/:id/duediligence/replan': 'dd.replanned',
  'POST /projects/:id/duediligence/redo/:agentId': 'dd.expert_redone',
  'POST /projects/:id/pipeline/full': 'pipeline.full_started',
  'POST /projects/:id/pipeline/stop': 'pipeline.full_stopped',
  'POST /projects/:id/advance': 'stage.advanced',
  'POST /projects/:id/stage/:target': 'stage.goto',
  'POST /projects/:id/stage/:target/redo': 'stage.redone',
  'POST /projects/:id/overview/modules/:key/retry': 'overview.module_retried',
  'POST /projects/:id/team/messages': 'chat.team_sent',
  'POST /projects/:id/private/:agentId/messages': 'chat.private_sent',
  'POST /projects/:id/conversations': 'conversation.created',
  'POST /projects/:id/conversations/:cid/messages': 'chat.custom_sent',
  'POST /projects/:id/interventions': 'intervention',
  'DELETE /projects/:id/conversations/:cid': 'conversation.deleted',
  'PUT /projects/:id/notes': 'note.saved',
  'POST /projects/:id/notes/items': 'note.added',
  'POST /projects/:id/notes/pending/:itemId/accept': 'note.accepted',
  'POST /projects/:id/notes/pending/:itemId/reject': 'note.rejected',
  'GET /projects/:id/documents/:lineageId/versions': '', // 忽略
  'PUT /profile': 'profile.updated',
  'PUT /password': 'password.changed',
  'PUT /investment-prefs': 'prefs.saved',
  'PUT /sectors': 'sectors.updated',
  'PUT /model': 'model.updated',
};

/** 挂在各业务路由（requireAuth 之后）：成功的写操作自动记一条埋点。读操作(GET)不记。
 * 多个路由都挂在 '/api' → 同一请求会经过多个 trackActions；用请求级标志确保只记一次。 */
export const trackActions: MiddlewareHandler = async (c, next) => {
  const first = !c.get('_trk');
  if (first) c.set('_trk', true);
  await next();
  if (!first) return; // 同一请求的后续 trackActions 跳过
  const method = c.req.method;
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return;
  const st = c.res.status;
  if (st < 200 || st >= 300) return;
  const auth = c.get('auth') as { orgId?: string; sub?: string } | undefined;
  if (!auth?.orgId) return;
  const rp = ((c.req as unknown as { routePath?: string }).routePath || c.req.path)
    .replace(/^\/api(\/(settings|kb|admin|analytics|auth))?/, '') || '/';
  const key = `${method} ${rp}`;
  if (key in ACTION_MAP && ACTION_MAP[key] === '') return; // 显式忽略
  const event = ACTION_MAP[key] || `action:${method} ${rp}`;
  let params: Record<string, string> = {};
  try { params = c.req.param() as Record<string, string>; } catch { /* ignore */ }
  void track(event, { orgId: auth.orgId, userId: auth.sub, projectId: params.id, source: 'server', props: params });
};

/** 刷新用户最近活跃时间（鉴权中间件调用，已节流） */
export function touchActive(userId: string): void {
  if (!userId) return;
  const t = Date.now();
  const prev = lastTouch.get(userId) ?? 0;
  if (t - prev < TOUCH_GAP_MS) return;
  lastTouch.set(userId, t);
  void db.update(schema.users).set({ lastActiveAt: new Date() }).where(eq(schema.users.id, userId)).catch(() => {});
}
