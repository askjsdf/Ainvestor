/**
 * 统一上下文构建器 —— 所有 agent 调用共用同一份"项目上下文"，质量优先、按预算吃满。
 * 全量注入：完整资料 + 全量已有报告 + 完整对话历史（各按 config.ctx 字符预算）。
 * 消除此前"总监最贫、专家次之"的厚薄不一。
 */
import { and, asc, eq } from 'drizzle-orm';
import { AGENTS, renderNotesForContext, type AgentId, type NoteItem } from '@ainvestor/shared';
import { db, schema } from '../db';
import { config } from '../config';
import { getInvestmentPrefs, renderPrefsForContext } from './prefs';

function cap(s: string, n: number): string {
  if (s.length <= n) return s;
  return s.slice(0, n) + '\n…（内容较长，已按上下文预算截断；如需更全请提高 CTX_*_CHARS）';
}

export async function loadProjectRow(projectId: string) {
  const [p] = await db.select().from(schema.projects).where(eq(schema.projects.id, projectId)).limit(1);
  return p;
}

/**
 * 项目档案卡 + 项目笔记（Memory）。
 * factCard = 背调派生的关键事实；笔记 = 用户确认的事实与打分口径（仅已接受正文）。
 * 两者一起注入各 agent；笔记优先级更高，含「不纳入打分」口径。
 */
export function factCardOf(proj: { factCard?: string | null; note?: NoteItem[] | null } | undefined): string {
  const fc = (proj?.factCard ?? '').trim();
  const notes = renderNotesForContext(proj?.note ?? []);
  const parts = [fc, notes].filter(Boolean);
  return parts.length ? cap(parts.join('\n\n'), config.ctx.factCardChars) : '';
}

/** 全部已解析资料的完整文本（按预算） */
export async function loadSourcesText(projectId: string, capChars = config.ctx.sourcesChars): Promise<string> {
  const srcs = await db
    .select()
    .from(schema.sources)
    .where(eq(schema.sources.projectId, projectId))
    .orderBy(asc(schema.sources.createdAt));
  const parts = srcs
    .filter((s) => s.parseStatus === 'parsed' && s.parsedText)
    .map((s) => `--- 资料：${s.name} ---\n${s.parsedText}`);
  return parts.length ? cap(parts.join('\n\n'), capChars) : '';
}

/** 全量已有报告（最新版）的完整文本（按预算）；可按 agentIds 过滤 */
export async function loadReportsText(
  projectId: string,
  opts: { agentIds?: AgentId[]; capChars?: number } = {},
): Promise<string> {
  const capChars = opts.capChars ?? config.ctx.reportsChars;
  let rows = await db
    .select()
    .from(schema.reports)
    .where(and(eq(schema.reports.projectId, projectId), eq(schema.reports.status, 'ready'), eq(schema.reports.isLatest, true)))
    .orderBy(asc(schema.reports.createdAt));
  if (opts.agentIds) rows = rows.filter((r) => opts.agentIds!.includes(r.agentId as AgentId));
  const parts = rows.map(
    (r) =>
      `## ${AGENTS[r.agentId as AgentId]?.nickname ?? r.agentId}《${r.title}》(v${r.version})\n` +
      `${r.conclusion ? `结论：${r.conclusion}\n` : ''}${r.markdown ?? ''}`,
  );
  return parts.length ? cap(parts.join('\n\n'), capChars) : '';
}

/** 某会话的完整对话历史（按字符预算从尾部保留最近内容） */
export async function loadHistoryText(conversationId: string, capChars = config.ctx.historyChars): Promise<string> {
  const rows = await db
    .select()
    .from(schema.chatMessages)
    .where(eq(schema.chatMessages.conversationId, conversationId))
    .orderBy(asc(schema.chatMessages.createdAt));
  const lines = rows
    .map((r) => {
      const who =
        r.authorType === 'user'
          ? '用户'
          : r.authorType === 'agent'
            ? AGENTS[r.agentId as AgentId]?.nickname ?? '专家'
            : '系统';
      return `${who}：${r.content}`;
    })
    .filter((l) => l.trim().length > 3);
  // 从最近往前累计到预算，保证保留最新对话
  const kept: string[] = [];
  let total = 0;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (total + lines[i].length > capChars && kept.length) break;
    kept.unshift(lines[i]);
    total += lines[i].length;
  }
  return kept.join('\n');
}

/** 用户在对话中显式引用的资料/报告 → 拼成"引用内容"文本注入给 agent */
export async function loadRefsText(
  projectId: string,
  refs: { sources?: string[]; reports?: string[] } | undefined,
  capChars = 8000,
): Promise<string> {
  if (!refs || (!refs.sources?.length && !refs.reports?.length)) return '';
  const blocks: string[] = [];
  for (const sid of refs.sources ?? []) {
    const [s] = await db
      .select()
      .from(schema.sources)
      .where(and(eq(schema.sources.id, sid), eq(schema.sources.projectId, projectId)))
      .limit(1);
    if (s?.parsedText) blocks.push(`【引用资料：${s.name}】\n${s.parsedText}`);
  }
  for (const rid of refs.reports ?? []) {
    const [r] = await db
      .select()
      .from(schema.reports)
      .where(and(eq(schema.reports.id, rid), eq(schema.reports.projectId, projectId)))
      .limit(1);
    if (r) blocks.push(`【引用报告：${r.title}】\n${r.markdown ?? ''}`);
  }
  const joined = blocks.join('\n\n');
  return joined.length > capChars ? joined.slice(0, capChars) + '\n…（引用内容较长已截断）' : joined;
}

export interface ProjectContext {
  proj: typeof schema.projects.$inferSelect | undefined;
  project: { name: string; industry: string; financingRound: string; description: string };
  factCard: string;
  sourcesText: string;
  reportsText: string;
  historyText: string;
}

/**
 * 组装一个 agent 调用所需的完整上下文。
 * @param conversationId 提供则注入该会话完整历史
 * @param reportAgentIds 提供则只注入这些专家的报告（不提供=全部）
 */
export async function buildProjectContext(opts: {
  projectId: string;
  conversationId?: string;
  reportAgentIds?: AgentId[];
}): Promise<ProjectContext> {
  const proj = await loadProjectRow(opts.projectId);
  const [sourcesText, reportsText, historyText, prefs] = await Promise.all([
    loadSourcesText(opts.projectId),
    loadReportsText(opts.projectId, { agentIds: opts.reportAgentIds }),
    opts.conversationId ? loadHistoryText(opts.conversationId) : Promise.resolve(''),
    proj?.orgId ? getInvestmentPrefs(proj.orgId) : Promise.resolve(''),
  ]);
  // factCard = 项目档案卡 + 项目笔记 + 本机构投资偏好（三者一起注入各专家）
  const prefsBlock = renderPrefsForContext(prefs);
  const factCard = [factCardOf(proj), prefsBlock].filter(Boolean).join('\n\n');
  return {
    proj,
    project: {
      name: proj?.name ?? '',
      industry: proj?.industry ?? '',
      financingRound: proj?.financingRound ?? '',
      description: proj?.description ?? '',
    },
    factCard,
    sourcesText,
    reportsText,
    historyText,
  };
}
