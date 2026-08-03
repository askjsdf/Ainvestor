import { Hono } from 'hono';
import { z } from 'zod';
import { and, eq, desc } from 'drizzle-orm';
import { db, schema, toProjectDTO, toSourceDTO } from '../db';
import { requireAuth } from '../auth';
import { uid } from '../lib';
import { storage } from '../storage';
import { guessKind, humanSize } from '../storage/parser';
import { ingestSource } from '../storage/vision';
import { estimateTokens } from '../runtime/tokens';
import { refreshFactCard } from '../runtime/orchestrator';
import { eventHub } from '../events/hub';
import { config } from '../config';
import { hasCredits } from '../billing';
import { addSector } from '../runtime/sectors';
import { trackActions } from '../analytics';

const NO_CREDITS = { error: '积分不足（余额少于 5），请联系客服充值', code: 'NO_CREDITS' } as const;

const app = new Hono();
app.use('*', requireAuth);
app.use('*', trackActions);

/** 后台解析上传文件（图片型走 GLM-4V）：完成后更新状态 + 广播 + 重建档案卡 */
async function parseSourceAsync(id: string, projectId: string, buf: Buffer, name: string): Promise<void> {
  const { text, status } = await ingestSource(buf, name);
  // 解析诊断（前置日志）：每份文件解析出多少 token；大文件却近零 token → 疑似扫描件/图片型，AI 看不见其内容。
  const tokens = text ? estimateTokens(text) : 0;
  const kb = Math.round(buf.length / 1024);
  if (status === 'parsed' && tokens < 50 && kb > 100) {
    // eslint-disable-next-line no-console
    console.warn(`[parse] ⚠️ 「${name}」${kb}KB 仅解析出 ${tokens} tok —— 疑似扫描件/图片型，AI 将看不到其内容（需 OCR/视觉，后续优化）`);
  } else {
    // eslint-disable-next-line no-console
    console.log(`[parse] 「${name}」${kb}KB → ${tokens} tok（${status}）`);
  }
  await db.update(schema.sources).set({ parseStatus: status, parsedText: text || null }).where(eq(schema.sources.id, id));
  const [s] = await db.select().from(schema.sources).where(eq(schema.sources.id, id)).limit(1);
  if (s) await eventHub.emit({ type: 'source.updated', projectId, source: toSourceDTO(s), at: new Date().toISOString() });
  if (text) void refreshFactCard(projectId);
}

/** 校验项目归属当前机构，返回 row 或 null */
async function getOwnedProject(id: string, orgId: string) {
  const [p] = await db
    .select()
    .from(schema.projects)
    .where(and(eq(schema.projects.id, id), eq(schema.projects.orgId, orgId)))
    .limit(1);
  return p ?? null;
}

app.get('/projects', async (c) => {
  const { orgId } = c.get('auth');
  const rows = await db
    .select()
    .from(schema.projects)
    .where(eq(schema.projects.orgId, orgId))
    .orderBy(desc(schema.projects.updatedAt));
  return c.json(rows.map(toProjectDTO));
});

const createSchema = z.object({
  name: z.string().min(1),
  industry: z.string().default(''),
  financingRound: z.string().default(''),
  description: z.string().default(''),
});

app.post('/projects', async (c) => {
  const { orgId, sub } = c.get('auth');
  if (!(await hasCredits(orgId))) return c.json(NO_CREDITS, 402);
  const body = createSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!body.success) return c.json({ error: 'invalid input', code: 'BAD_REQUEST' }, 400);
  const [u] = await db.select().from(schema.users).where(eq(schema.users.id, sub)).limit(1);
  const id = uid('p_');
  await db.insert(schema.projects).values({
    id,
    orgId,
    name: body.data.name,
    industry: body.data.industry,
    financingRound: body.data.financingRound,
    description: body.data.description,
    currentStage: 'background_check',
    ownerUserId: sub,
    ownerName: u?.name ?? '我',
    radar: [
      { subject: '技术', score: 0, fullMark: 100 },
      { subject: '市场', score: 0, fullMark: 100 },
      { subject: '风控', score: 0, fullMark: 100 },
      { subject: '团队', score: 0, fullMark: 100 },
      { subject: '产品', score: 0, fullMark: 100 },
    ],
  });
  void addSector(orgId, body.data.industry); // 记忆赛道，供下次直接选
  const [p] = await db.select().from(schema.projects).where(eq(schema.projects.id, id)).limit(1);
  return c.json(toProjectDTO(p));
});

app.get('/projects/:id', async (c) => {
  const { orgId } = c.get('auth');
  const p = await getOwnedProject(c.req.param('id'), orgId);
  if (!p) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  return c.json(toProjectDTO(p));
});

const renameSchema = z.object({ name: z.string().min(1).max(100) });
app.patch('/projects/:id', async (c) => {
  const { orgId } = c.get('auth');
  const pid = c.req.param('id');
  if (!(await getOwnedProject(pid, orgId))) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  const body = renameSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!body.success) return c.json({ error: 'invalid input', code: 'BAD_REQUEST' }, 400);
  await db.update(schema.projects).set({ name: body.data.name.trim(), updatedAt: new Date() }).where(eq(schema.projects.id, pid));
  const [p] = await db.select().from(schema.projects).where(eq(schema.projects.id, pid)).limit(1);
  return c.json(toProjectDTO(p));
});

app.delete('/projects/:id', async (c) => {
  const { orgId } = c.get('auth');
  const pid = c.req.param('id');
  if (!(await getOwnedProject(pid, orgId))) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  
  // 删除项目的所有相关数据
  await db.delete(schema.reports).where(eq(schema.reports.projectId, pid));
  await db.delete(schema.runs).where(eq(schema.runs.projectId, pid));
  await db.delete(schema.blockers).where(eq(schema.blockers.projectId, pid));
  await db.delete(schema.deliverables).where(eq(schema.deliverables.projectId, pid));
  await db.delete(schema.chatMessages).where(eq(schema.chatMessages.projectId, pid));
  await db.delete(schema.sources).where(eq(schema.sources.projectId, pid));
  await db.delete(schema.projects).where(eq(schema.projects.id, pid));
  
  return c.json({ success: true });
});

// ---- 资料 ----
app.get('/projects/:id/sources', async (c) => {
  const { orgId } = c.get('auth');
  const pid = c.req.param('id');
  if (!(await getOwnedProject(pid, orgId))) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  const rows = await db.select().from(schema.sources).where(eq(schema.sources.projectId, pid));
  return c.json(rows.map(toSourceDTO));
});

const uploadSchema = z.object({ name: z.string(), size: z.string().default(''), kind: z.string() });

app.post('/projects/:id/sources', async (c) => {
  const { orgId } = c.get('auth');
  const pid = c.req.param('id');
  if (!(await getOwnedProject(pid, orgId))) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  if (!(await hasCredits(orgId))) return c.json(NO_CREDITS, 402);
  const id = uid('s_');
  const ct = c.req.header('Content-Type') ?? '';

  if (ct.includes('multipart/form-data')) {
    // 真文件上传：存储 + 解析为文本
    const form = await c.req.parseBody();
    const file = form['file'];
    if (!file || typeof file === 'string') return c.json({ error: 'no file', code: 'BAD_REQUEST' }, 400);
    const buf = Buffer.from(await file.arrayBuffer());
    if (buf.length > config.maxUploadBytes) {
      return c.json(
        { error: `文件过大（上限 ${Math.round(config.maxUploadBytes / 1024 / 1024)}MB）`, code: 'FILE_TOO_LARGE' },
        413,
      );
    }
    const name = file.name || 'upload';
    const kind = guessKind(name);
    const key = `sources/${pid}/${id}`;
    await storage.put(key, buf);
    // 异步解析：先以 pending 入库立即返回，后台跑（图片型走 GLM-4V 较慢）
    await db.insert(schema.sources).values({
      id, projectId: pid, name, kind, size: humanSize(buf.length),
      storageKey: key, parseStatus: 'pending', parsedText: null,
    });
    void parseSourceAsync(id, pid, buf, name);
  } else {
    // 兼容：仅元数据（Mock 平价）
    const body = uploadSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!body.success) return c.json({ error: 'invalid input', code: 'BAD_REQUEST' }, 400);
    await db.insert(schema.sources).values({ id, projectId: pid, ...body.data });
  }
  await db.update(schema.projects)
    .set({ sourceCount: (await db.select().from(schema.sources).where(eq(schema.sources.projectId, pid))).length })
    .where(eq(schema.projects.id, pid));
  const [s] = await db.select().from(schema.sources).where(eq(schema.sources.id, id)).limit(1);
  // 文本型 / Mock：解析在 parseSourceAsync 里完成并重建档案卡；此处仅返回当前快照
  return c.json(toSourceDTO(s));
});

const RAW_MIME: Record<string, string> = {
  pdf: 'application/pdf',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  ppt: 'application/vnd.ms-powerpoint',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  doc: 'application/msword',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xls: 'application/vnd.ms-excel',
  csv: 'text/csv',
  txt: 'text/plain',
  md: 'text/markdown',
};

// 删除单份资料（删库 + 删存储 + 更新计数 + 重建档案卡）
app.delete('/projects/:id/sources/:sid', async (c) => {
  const { orgId } = c.get('auth');
  const pid = c.req.param('id');
  if (!(await getOwnedProject(pid, orgId))) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  const sid = c.req.param('sid');
  const [s] = await db
    .select()
    .from(schema.sources)
    .where(and(eq(schema.sources.id, sid), eq(schema.sources.projectId, pid)))
    .limit(1);
  if (!s) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  if (s.storageKey) await storage.delete(s.storageKey);
  await db.delete(schema.sources).where(eq(schema.sources.id, sid));
  await db.update(schema.projects)
    .set({ sourceCount: (await db.select().from(schema.sources).where(eq(schema.sources.projectId, pid))).length })
    .where(eq(schema.projects.id, pid));
  // 资料变了 → 异步重建档案卡（无剩余资料时 refreshFactCard 内部会早退）
  void refreshFactCard(pid);
  return c.json({ ok: true });
});

// 资料详情（含解析文本，供前端预览）
app.get('/projects/:id/sources/:sid', async (c) => {
  const { orgId } = c.get('auth');
  const pid = c.req.param('id');
  if (!(await getOwnedProject(pid, orgId))) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  const [s] = await db
    .select()
    .from(schema.sources)
    .where(and(eq(schema.sources.id, c.req.param('sid')), eq(schema.sources.projectId, pid)))
    .limit(1);
  if (!s) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  return c.json({ id: s.id, name: s.name, kind: s.kind, parseStatus: s.parseStatus, text: s.parsedText ?? '' });
});

// 下载用户上传的原始文件
app.get('/projects/:id/sources/:sid/raw', async (c) => {
  const { orgId } = c.get('auth');
  const pid = c.req.param('id');
  if (!(await getOwnedProject(pid, orgId))) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  const [s] = await db
    .select()
    .from(schema.sources)
    .where(and(eq(schema.sources.id, c.req.param('sid')), eq(schema.sources.projectId, pid)))
    .limit(1);
  if (!s?.storageKey) return c.json({ error: 'no file', code: 'NOT_FOUND' }, 404);
  const buf = await storage.get(s.storageKey);
  if (!buf) return c.json({ error: 'gone', code: 'NOT_FOUND' }, 404);
  const ext = s.name.toLowerCase().split('.').pop() ?? '';
  c.header('Content-Type', RAW_MIME[ext] ?? 'application/octet-stream');
  c.header('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(s.name)}`);
  return c.body(new Uint8Array(buf));
});

export default app;
