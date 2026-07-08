/**
 * 项目笔记（Memory）：用户与 AI 对齐的「事实 + 打分口径」清单。
 * - 背景调查后自动起草初稿（缺失/冲突两类 bullet）；
 * - 每完成一个阶段（多份报告落定后 debounce 合并）→ AI 提「待确认」新增条目；
 * - 用户拥有最高权限：正文可增删改；AI 建议须逐条 ✓ 才进正文（进而进入分析）。
 * 注入：仅「已接受正文」经 renderNotesForContext 拼进 factCard，喂给各专家。
 */
import { and, desc, eq, gt } from 'drizzle-orm';
import { generateObject } from 'ai';
import { z } from 'zod';
import { moduleConfig, MODULE_KEYS, createModel } from '@ainvestor/agents';
import type { NoteItem, ProjectNotes, OverviewModuleKey } from '@ainvestor/shared';
import { db, schema } from '../db';
import { eventHub } from '../events/hub';
import { config } from '../config';
import { uid } from '../lib';
import { wrapModelForCost } from '../analytics/modelCost';
import { enterProjectCtx } from '../analytics/costctx';

const now = () => new Date().toISOString();

// ─── 读写底层 ─────────────────────────────────────────────────────────────────
async function loadNoteRow(projectId: string) {
  const [row] = await db
    .select({ note: schema.projects.note, notePending: schema.projects.notePending, noteUnseen: schema.projects.noteUnseen, noteUpdatedAt: schema.projects.noteUpdatedAt })
    .from(schema.projects)
    .where(eq(schema.projects.id, projectId))
    .limit(1);
  return row;
}

export async function getNotes(projectId: string): Promise<ProjectNotes> {
  const row = await loadNoteRow(projectId);
  return { items: row?.note ?? [], pending: row?.notePending ?? [], unseen: !!row?.noteUnseen };
}

async function persist(projectId: string, patch: Partial<{ note: NoteItem[]; notePending: NoteItem[]; noteUnseen: boolean; noteUpdatedAt: Date }>) {
  await db.update(schema.projects).set(patch).where(eq(schema.projects.id, projectId));
}

/** 落库后广播最新笔记态（前端刷新 + 红点） */
async function emitNotes(projectId: string) {
  const notes = await getNotes(projectId);
  await eventHub.emit({ type: 'notes.updated', projectId, notes, at: now() });
}

const mkItem = (text: string, source: NoteItem['source'], category?: string, excludeFromScoring?: boolean): NoteItem => ({
  id: uid(), text: text.trim(), category, excludeFromScoring, source, createdAt: now(),
});

/** 归一化用于去重（去空白/标点差异） */
const norm = (s: string) => s.replace(/\s+/g, '').replace(/[，。、；：,.;:]/g, '').toLowerCase();

// ─── 起草：背景调查后 ─────────────────────────────────────────────────────────
/**
 * 从 overview 起草笔记初稿：gap 字段 → 待补充；conflict 字段 → 冲突。
 * 仅当笔记为空时起草（避免覆盖用户已编辑内容）。已知事实不入笔记（由 factCard 覆盖）。
 */
export async function draftNotesFromOverview(projectId: string): Promise<void> {
  const row = await loadNoteRow(projectId);
  if (row?.note && row.note.length) return; // 已有笔记 → 不覆盖
  const [proj] = await db.select({ overview: schema.projects.overview }).from(schema.projects).where(eq(schema.projects.id, projectId)).limit(1);
  const modules = proj?.overview?.modules;
  if (!modules) return;

  const items: NoteItem[] = [];
  for (const key of MODULE_KEYS as OverviewModuleKey[]) {
    const mod = modules[key];
    if (!mod?.fields) continue;
    let cfg;
    try { cfg = moduleConfig(key); } catch { continue; }
    for (const def of cfg.fields) {
      const f = mod.fields[def.id];
      if (!f) continue;
      if (f.status === 'gap') {
        items.push(mkItem(`缺失·${cfg.label}·${def.label}：公开渠道未获取到`, 'overview', '待补充'));
      } else if (f.status === 'conflict') {
        const bp = f.bp?.value?.trim() || '未知';
        const ext = f.ext?.value?.trim() || '未知';
        items.push(mkItem(`冲突·${def.label}：BP「${bp}」 vs 外部「${ext}」`, 'overview', '冲突'));
      }
    }
  }
  if (!items.length) return; // 没缺口/冲突 → 不打扰
  await persist(projectId, { note: items, noteUnseen: true, noteUpdatedAt: new Date() });
  await emitNotes(projectId);
  // eslint-disable-next-line no-console
  console.log(`[notes] 背调后起草笔记：${items.length} 条（缺失/冲突）`);
}

// ─── 增量更新：阶段报告落定后（debounce 合并一批）──────────────────────────────
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const DEBOUNCE_MS = Number(process.env.NOTES_DEBOUNCE_MS ?? 9000);

/** 报告 ready 后调用：debounce，等一批报告落定再合并成一次 AI 更新 */
export function scheduleNotesUpdate(projectId: string): void {
  const prev = timers.get(projectId);
  if (prev) clearTimeout(prev);
  timers.set(projectId, setTimeout(() => {
    timers.delete(projectId);
    void runNotesUpdate(projectId).catch((e) => console.warn('[notes] update failed:', (e as Error).message));
  }, DEBOUNCE_MS));
}

const ProposalSchema = z.object({
  items: z.array(z.object({ text: z.string().describe('一句话的新要点，具体、含关键数字/事实') })).max(6),
});

async function runNotesUpdate(projectId: string): Promise<void> {
  enterProjectCtx(projectId); // 成本归因
  const model = wrapModelForCost(createModel(config.llm));
  if (!model) return;
  const row = await loadNoteRow(projectId);
  const since = row?.noteUpdatedAt ?? new Date(0);

  // 上次更新以来新完成的报告
  const reports = await db
    .select({ title: schema.reports.title, markdown: schema.reports.markdown, updatedAt: schema.reports.updatedAt })
    .from(schema.reports)
    .where(and(eq(schema.reports.projectId, projectId), eq(schema.reports.status, 'ready'), eq(schema.reports.isLatest, true), gt(schema.reports.updatedAt, since)))
    .orderBy(desc(schema.reports.updatedAt))
    .limit(6);
  if (!reports.length) return;

  const existing = [...(row?.note ?? []), ...(row?.notePending ?? [])];
  const existingText = existing.map((i) => `- ${i.text}`).join('\n') || '（暂无）';
  const reportsText = reports.map((r) => `《${r.title}》\n${(r.markdown ?? '').slice(0, 2500)}`).join('\n\n---\n\n');

  let proposed: string[] = [];
  try {
    const { object } = await generateObject({
      model,
      schema: ProposalSchema,
      system: '你在维护一份投资项目笔记（一条条 bullet 要点，作为后续分析的事实依据）。只输出笔记里还没有的新要点。',
      prompt: `# 已有笔记条目\n${existingText}\n\n# 最新完成的分析报告\n${reportsText}\n\n# 任务\n从上面报告里提炼**笔记中尚未记录、且对投资判断重要**的新事实/新洞察，每条一句话、具体（含关键数字/名称/风险）。最多 6 条；没有值得新增的就返回空数组。不要重复已有条目、不要泛泛而谈。【硬性约束】字符串内不要用英文双引号 "。`,
      temperature: 0.3,
      maxTokens: 700,
    });
    proposed = object.items.map((i) => i.text.trim()).filter(Boolean);
  } catch (e) {
    console.warn('[notes] propose failed:', (e as Error).message);
    return;
  }

  // 去重（against 已有正文 + 已有 pending）
  const seen = new Set(existing.map((i) => norm(i.text)));
  const fresh = proposed.filter((t) => { const k = norm(t); if (seen.has(k)) return false; seen.add(k); return true; });
  if (!fresh.length) { await persist(projectId, { noteUpdatedAt: new Date() }); return; }

  const pending = [...(row?.notePending ?? []), ...fresh.map((t) => mkItem(t, 'ai', '洞察'))];
  await persist(projectId, { notePending: pending, noteUnseen: true, noteUpdatedAt: new Date() });
  await emitNotes(projectId);
  // eslint-disable-next-line no-console
  console.log(`[notes] 阶段后新增 ${fresh.length} 条待确认建议`);
}

// ─── 用户操作 ─────────────────────────────────────────────────────────────────
/** 用户替换正文（增删改/排序/切换不纳入打分）——正文即分析输入 */
export async function saveNoteItems(projectId: string, items: NoteItem[]): Promise<ProjectNotes> {
  await persist(projectId, { note: items });
  await emitNotes(projectId);
  return getNotes(projectId);
}

/** 追加一条正文（报告划词加入 / 手动新增）→ 直接进正文（用户显式动作） */
export async function addNoteItem(projectId: string, text: string, source: NoteItem['source'] = 'user'): Promise<ProjectNotes> {
  const t = text.trim();
  if (!t) return getNotes(projectId);
  const row = await loadNoteRow(projectId);
  const items = [...(row?.note ?? []), mkItem(t, source, source === 'highlight' ? '洞察' : undefined)];
  await persist(projectId, { note: items, noteUnseen: true });
  await emitNotes(projectId);
  return getNotes(projectId);
}

/** 接受一条 AI 建议（可带修改后的文本）→ 移入正文 */
export async function acceptPending(projectId: string, itemId: string, editedText?: string): Promise<ProjectNotes> {
  const row = await loadNoteRow(projectId);
  const pending = row?.notePending ?? [];
  const it = pending.find((p) => p.id === itemId);
  if (!it) return getNotes(projectId);
  const accepted: NoteItem = { ...it, text: (editedText ?? it.text).trim() || it.text };
  await persist(projectId, { note: [...(row?.note ?? []), accepted], notePending: pending.filter((p) => p.id !== itemId) });
  await emitNotes(projectId);
  return getNotes(projectId);
}

/** 拒绝一条 AI 建议 */
export async function rejectPending(projectId: string, itemId: string): Promise<ProjectNotes> {
  const row = await loadNoteRow(projectId);
  await persist(projectId, { notePending: (row?.notePending ?? []).filter((p) => p.id !== itemId) });
  await emitNotes(projectId);
  return getNotes(projectId);
}

/** 清红点（用户已查看笔记） */
export async function markNotesSeen(projectId: string): Promise<void> {
  await persist(projectId, { noteUnseen: false });
}
