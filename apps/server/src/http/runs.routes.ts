import { Hono } from 'hono';
import { and, eq, asc } from 'drizzle-orm';
import {
  db,
  schema,
  toRunDTO,
  toRunNodeDTO,
  toReportDTO,
  toDeliverableDTO,
  toBlockerDTO,
  toChatDTO,
} from '../db';
import { requireAuth } from '../auth';
import { storage } from '../storage';
import { generateWord } from '../runtime/docgen';
import { exportDocuments, overviewToDocument, type ExportFormat } from '../export';
import { listCustomConversations, deleteCustomConversation } from '../runtime/conversations';
import { getNotes, saveNoteItems, addNoteItem, acceptPending, rejectPending, markNotesSeen } from '../runtime/notes';
import { track, trackActions } from '../analytics';
import type { NoteItem } from '@ainvestor/shared';
import { z } from 'zod';

function pickFormat(s?: string): ExportFormat {
  return s === 'pdf' || s === 'ppt' ? s : 'word';
}

const app = new Hono();
app.use('*', requireAuth);
app.use('*', trackActions);

const MIME: Record<string, string> = {
  word: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ppt: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  excel: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pdf: 'application/pdf',
};

async function owns(projectId: string, orgId: string) {
  const [p] = await db
    .select({ id: schema.projects.id, activeRunId: schema.projects.activeRunId })
    .from(schema.projects)
    .where(and(eq(schema.projects.id, projectId), eq(schema.projects.orgId, orgId)))
    .limit(1);
  return p ?? null;
}

app.get('/projects/:id/run', async (c) => {
  const { orgId } = c.get('auth');
  const pid = c.req.param('id');
  const p = await owns(pid, orgId);
  if (!p) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  if (!p.activeRunId) return c.json(null);
  const [run] = await db.select().from(schema.runs).where(eq(schema.runs.id, p.activeRunId)).limit(1);
  if (!run) return c.json(null);
  const nodes = await db.select().from(schema.runNodes).where(eq(schema.runNodes.runId, run.id)).orderBy(asc(schema.runNodes.startedAt));
  return c.json(toRunDTO(run, nodes.map(toRunNodeDTO)));
});

app.get('/projects/:id/reports', async (c) => {
  const { orgId } = c.get('auth');
  const pid = c.req.param('id');
  if (!(await owns(pid, orgId))) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  // 只返回已完成的报告；streaming 状态只在 WS 实时流中有意义，刷新后的残留无用
  const rows = await db
    .select()
    .from(schema.reports)
    .where(and(eq(schema.reports.projectId, pid), eq(schema.reports.status, 'ready'), eq(schema.reports.isLatest, true)))
    .orderBy(asc(schema.reports.createdAt));
  return c.json(rows.map(toReportDTO));
});

app.get('/projects/:id/deliverables', async (c) => {
  const { orgId } = c.get('auth');
  const pid = c.req.param('id');
  if (!(await owns(pid, orgId))) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  const rows = await db.select().from(schema.deliverables).where(eq(schema.deliverables.projectId, pid));
  return c.json(rows.map(toDeliverableDTO));
});

app.get('/projects/:id/blockers', async (c) => {
  const { orgId } = c.get('auth');
  const pid = c.req.param('id');
  if (!(await owns(pid, orgId))) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  const rows = await db.select().from(schema.blockers).where(eq(schema.blockers.projectId, pid));
  return c.json(rows.map(toBlockerDTO));
});

app.get('/projects/:id/chat', async (c) => {
  const { orgId } = c.get('auth');
  const pid = c.req.param('id');
  if (!(await owns(pid, orgId))) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  const rows = await db.select().from(schema.chatMessages).where(eq(schema.chatMessages.projectId, pid)).orderBy(asc(schema.chatMessages.createdAt));
  return c.json(rows.map(toChatDTO));
});

// 自定义群聊：列表（供前端渲染 Tab 与成员）
app.get('/projects/:id/conversations', async (c) => {
  const { orgId } = c.get('auth');
  const pid = c.req.param('id');
  if (!(await owns(pid, orgId))) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  return c.json(await listCustomConversations(pid));
});

// 自定义群聊：删除（连同消息）。放读路由：即便积分不足也允许清理
app.delete('/projects/:id/conversations/:cid', async (c) => {
  const { orgId } = c.get('auth');
  const pid = c.req.param('id');
  if (!(await owns(pid, orgId))) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  await deleteCustomConversation(pid, c.req.param('cid'));
  return c.json({ ok: true });
});

// ── 项目笔记（Memory）：读 + 用户编辑（放读路由，仅鉴权，不受积分闸） ──
const noteItemsSchema = z.object({ items: z.array(z.any()) });
async function guard(c: any): Promise<string | null> {
  const { orgId } = c.get('auth');
  const pid = c.req.param('id');
  return (await owns(pid, orgId)) ? pid : null;
}

app.get('/projects/:id/notes', async (c) => {
  const pid = await guard(c);
  if (!pid) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  return c.json(await getNotes(pid));
});

// 用户替换正文（增删改/排序/切换不纳入打分）
app.put('/projects/:id/notes', async (c) => {
  const pid = await guard(c);
  if (!pid) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  const body = noteItemsSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!body.success) return c.json({ error: 'invalid input', code: 'BAD_REQUEST' }, 400);
  return c.json(await saveNoteItems(pid, body.data.items as NoteItem[]));
});

// 追加一条正文（报告划词加入 / 手动新增）
app.post('/projects/:id/notes/items', async (c) => {
  const pid = await guard(c);
  if (!pid) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  const body = z.object({ text: z.string().min(1), source: z.string().optional() }).safeParse(await c.req.json().catch(() => ({})));
  if (!body.success) return c.json({ error: 'invalid input', code: 'BAD_REQUEST' }, 400);
  return c.json(await addNoteItem(pid, body.data.text, (body.data.source as NoteItem['source']) ?? 'user'));
});

// 接受一条 AI 建议（可带修改文本）→ 进正文
app.post('/projects/:id/notes/pending/:itemId/accept', async (c) => {
  const pid = await guard(c);
  if (!pid) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  const body = z.object({ text: z.string().optional() }).safeParse(await c.req.json().catch(() => ({})));
  return c.json(await acceptPending(pid, c.req.param('itemId'), body.success ? body.data.text : undefined));
});

// 拒绝一条 AI 建议
app.post('/projects/:id/notes/pending/:itemId/reject', async (c) => {
  const pid = await guard(c);
  if (!pid) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  return c.json(await rejectPending(pid, c.req.param('itemId')));
});

// 清红点（用户已查看）
app.post('/projects/:id/notes/seen', async (c) => {
  const pid = await guard(c);
  if (!pid) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  await markNotesSeen(pid);
  return c.json({ ok: true });
});

// 取某 lineage（逻辑文档）的全部版本（时间/版本正序）
app.get('/projects/:id/documents/:lineageId/versions', async (c) => {
  const { orgId } = c.get('auth');
  const pid = c.req.param('id');
  if (!(await owns(pid, orgId))) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  const rows = await db
    .select()
    .from(schema.reports)
    .where(
      and(
        eq(schema.reports.projectId, pid),
        eq(schema.reports.lineageId, c.req.param('lineageId')),
        eq(schema.reports.status, 'ready'),
      ),
    )
    .orderBy(asc(schema.reports.version));
  return c.json(rows.map(toReportDTO));
});

// 统一导出：单篇文档 → word/pdf/ppt（即时生成）
app.get('/projects/:id/documents/:docId/export', async (c) => {
  const { orgId } = c.get('auth');
  const pid = c.req.param('id');
  if (!(await owns(pid, orgId))) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  const [r] = await db
    .select()
    .from(schema.reports)
    .where(and(eq(schema.reports.id, c.req.param('docId')), eq(schema.reports.projectId, pid)))
    .limit(1);
  if (!r) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  const [proj] = await db.select().from(schema.projects).where(eq(schema.projects.id, pid)).limit(1);
  const fmt = pickFormat(c.req.query('format'));
  const name = proj?.name ?? '项目';
  const { buffer, ext, mime } = await exportDocuments([toReportDTO(r)], fmt, name);
  void track('export.document', { orgId, userId: c.get('auth').sub, projectId: pid, source: 'server', props: { format: fmt, title: r.title } });
  c.header('Content-Type', mime);
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(`${name}-${r.title}.${ext}`)}`);
  return c.body(new Uint8Array(buffer));
});

// 统一导出：整套（背景调查 + 全部最新 ready 文档）→ word/pdf/ppt
app.get('/projects/:id/export', async (c) => {
  const { orgId } = c.get('auth');
  const pid = c.req.param('id');
  if (!(await owns(pid, orgId))) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  const rows = await db
    .select()
    .from(schema.reports)
    .where(and(eq(schema.reports.projectId, pid), eq(schema.reports.status, 'ready'), eq(schema.reports.isLatest, true)))
    .orderBy(asc(schema.reports.createdAt));
  const [proj] = await db.select().from(schema.projects).where(eq(schema.projects.id, pid)).limit(1);
  const name = proj?.name ?? '项目';
  // 背景调查（若已有）作为整套的第一节
  const docs = rows.map(toReportDTO);
  const ov = proj?.overview;
  if (ov && (ov.status === 'ready' || ov.status === 'partial')) docs.unshift(overviewToDocument(ov, name));
  const fmt = pickFormat(c.req.query('format'));
  const { buffer, ext, mime } = await exportDocuments(docs, fmt, name);
  void track('export.bundle', { orgId, userId: c.get('auth').sub, projectId: pid, source: 'server', props: { format: fmt, docs: docs.length } });
  c.header('Content-Type', mime);
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(`${name}-投资分析报告.${ext}`)}`);
  return c.body(new Uint8Array(buffer));
});

// 背景调查（项目总览）单独导出 → word/pdf/ppt
app.get('/projects/:id/overview/export', async (c) => {
  const { orgId } = c.get('auth');
  const pid = c.req.param('id');
  if (!(await owns(pid, orgId))) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  const [proj] = await db.select().from(schema.projects).where(eq(schema.projects.id, pid)).limit(1);
  const ov = proj?.overview;
  if (!ov || (ov.status !== 'ready' && ov.status !== 'partial')) {
    return c.json({ error: 'no overview', code: 'NOT_READY' }, 400);
  }
  const name = proj?.name ?? '项目';
  const fmt = pickFormat(c.req.query('format'));
  const { buffer, ext, mime } = await exportDocuments([overviewToDocument(ov, name)], fmt, name);
  void track('export.overview', { orgId, userId: c.get('auth').sub, projectId: pid, source: 'server', props: { format: fmt } });
  c.header('Content-Type', mime);
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(`${name}-背景调查报告.${ext}`)}`);
  return c.body(new Uint8Array(buffer));
});

// 单份报告导出为 Word
app.get('/projects/:id/reports/:rid/export', async (c) => {
  const { orgId } = c.get('auth');
  const pid = c.req.param('id');
  if (!(await owns(pid, orgId))) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  const [r] = await db
    .select()
    .from(schema.reports)
    .where(and(eq(schema.reports.id, c.req.param('rid')), eq(schema.reports.projectId, pid)))
    .limit(1);
  if (!r) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  const [proj] = await db.select().from(schema.projects).where(eq(schema.projects.id, pid)).limit(1);
  const name = proj?.name ?? '项目';
  const buf = await generateWord(r.title, name, [toReportDTO(r)]);
  c.header('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(`${name}-${r.title}.docx`)}`);
  return c.body(new Uint8Array(buf));
});

// 交付物下载（真实文件）
app.get('/projects/:id/deliverables/:did/download', async (c) => {
  const { orgId } = c.get('auth');
  const pid = c.req.param('id');
  if (!(await owns(pid, orgId))) return c.json({ error: 'not found', code: 'NOT_FOUND' }, 404);
  const [d] = await db
    .select()
    .from(schema.deliverables)
    .where(and(eq(schema.deliverables.id, c.req.param('did')), eq(schema.deliverables.projectId, pid)))
    .limit(1);
  if (!d?.storageKey) return c.json({ error: 'not ready', code: 'NOT_FOUND' }, 404);
  const buf = await storage.get(d.storageKey);
  if (!buf) return c.json({ error: 'gone', code: 'NOT_FOUND' }, 404);
  c.header('Content-Type', MIME[d.kind] ?? 'application/octet-stream');
  c.header('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(d.name)}`);
  return c.body(new Uint8Array(buf));
});

export default app;
