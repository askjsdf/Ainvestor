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
import { estimateTokens, capToTokens, fairShare } from './tokens';
import { recordCtx, recordSourcesDetail } from './ctxObs';

/** 按 token 预算裁剪，超出则追加截断提示。 */
function capTok(s: string, tokenBudget: number): string {
  const { text, truncated } = capToTokens(s, tokenBudget);
  return truncated ? text + '\n…（内容较长，已按上下文预算截断；如需更全请提高 CTX_*_TOKENS）' : text;
}

/** 高优先级文件（财务/访谈等关键材料）给更高保底额度，优先保证进入上下文。 */
const HIGH_PRIORITY_SOURCE = /财务|财报|营收|利润|现金流|回款|估值|访谈|尽调|纪要|finance|financ|revenue|interview/i;
function sourceFloor(name: string, base: number): number {
  return HIGH_PRIORITY_SOURCE.test(name) ? Math.round(base * 2) : base;
}

/** 取项目全部「已解析」资料（名称 + 全文，未截断），供注入与检索复用。内容完全相同的文件去重。 */
async function parsedSources(projectId: string): Promise<Array<{ name: string; text: string }>> {
  const srcs = await db
    .select()
    .from(schema.sources)
    .where(eq(schema.sources.projectId, projectId))
    .orderBy(asc(schema.sources.createdAt));
  const parsed = srcs
    .filter((s) => s.parseStatus === 'parsed' && s.parsedText)
    .map((s) => ({ name: s.name, text: s.parsedText as string }));
  // 去重：内容完全相同的文件只留第一份（用户常重复上传，如财务模型 ×2 白占预算）。
  const seen = new Map<string, string>();
  const out: Array<{ name: string; text: string }> = [];
  for (const p of parsed) {
    const key = `${p.text.length}:${p.text.slice(0, 200)}:${p.text.slice(-200)}`;
    const dupOf = seen.get(key);
    if (dupOf) {
      // eslint-disable-next-line no-console
      console.log(`[sources] 去重：跳过「${p.name}」（与「${dupOf}」内容相同）`);
      continue;
    }
    seen.set(key, p.name);
    out.push(p);
  }
  // 高优先文件（财务/访谈等关键材料）前置：紧预算场景（如 chat 限流取前 N token）下，
  // 保证财务模型等落在被保留的部分里，不因上传顺序靠后而漏掉。稳定排序，同优先级保持原顺序。
  const prio = (name: string) => (HIGH_PRIORITY_SOURCE.test(name) ? 1 : 0);
  out.sort((a, b) => prio(b.name) - prio(a.name));
  return out;
}

/** 资料引用标签：去扩展名 + 折叠空白 + 按词边界截断，作为正文引用来源名（如〔Genesis Financial Model〕〔红杉访谈〕）。 */
export function sourceLabel(name: string): string {
  const s = name.replace(/\.[a-z0-9]+$/i, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (s.length <= 28) return s;
  const cut = s.slice(0, 28);
  const sp = cut.lastIndexOf(' ');
  return sp > 16 ? cut.slice(0, sp) : cut; // 尽量不在词中间断，避免模型无法逐字照抄
}

/** 带引用标签的结构化资料（去重/前置后）。供注入头、search_sources、内部引用解析统一取用，保证标签一致。 */
export async function loadSourcesStructured(
  projectId: string,
): Promise<Array<{ name: string; label: string; text: string }>> {
  const parsed = await parsedSources(projectId);
  const seen = new Map<string, number>();
  return parsed.map((s) => {
    let label = sourceLabel(s.name);
    const n = (seen.get(label) ?? 0) + 1;
    seen.set(label, n);
    if (n > 1) label = `${label}#${n}`; // 标签重名 → 加序号，保证可唯一定位
    return { name: s.name, label, text: s.text };
  });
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
  return parts.length ? capTok(parts.join('\n\n'), config.ctx.factCardTokens) : '';
}

/**
 * 全部已解析资料的完整文本（按 token 预算，多文件公平配额）。
 * 逐文件保底 + 剩余按需分配（见 fairShare）：任何一份文件都不会被整段切掉，
 * 从根上修「先传 BP 吃满预算、后传财务/访谈被清零」的上下文匮乏 bug。
 */
export async function loadSourcesText(projectId: string, capTokens = config.ctx.sourcesTokens): Promise<string> {
  const parsed = await loadSourcesStructured(projectId);
  if (!parsed.length) return '';
  const sizes = parsed.map((s) => estimateTokens(s.text));
  const floors = parsed.map((s) => sourceFloor(s.name, config.ctx.perSourceFloorTokens));
  const alloc = fairShare(sizes, capTokens, floors);
  let truncated = 0;
  let usedTokens = 0;
  const detail: Array<{ name: string; raw: number; alloc: number; truncated: boolean }> = [];
  const parts = parsed.map((s, i) => {
    const r = capToTokens(s.text, alloc[i]);
    if (r.truncated) truncated++;
    usedTokens += r.tokens;
    detail.push({ name: s.name, raw: sizes[i], alloc: r.tokens, truncated: r.truncated });
    // 资料头带「引用标签」：正文引用本文件内容时用〔标签 p.N〕，实现多文件精确溯源（不再一律 BP）。
    return (
      `--- 资料：${s.name}（引用标签〔${s.label}〕）---\n${r.text}` +
      (r.truncated ? '\n…（本文件较长，已按配额截断；可在对话中检索或提高 CTX_SOURCES_TOKENS）' : '')
    );
  });
  recordCtx({ projectId, section: 'sources', tokens: usedTokens, budget: capTokens, files: parsed.length, truncated });
  recordSourcesDetail(projectId, detail); // 逐文件配额明细（去重打印），用于验证财务等大文件是否被截
  return parts.join('\n\n');
}

/** 检索专用：全部资料全文（不按预算截断），供 search_sources 按需捞回被注入预算截掉的内容。 */
export async function loadSourcesRawText(projectId: string): Promise<string> {
  const parsed = await parsedSources(projectId);
  return parsed.map((s) => `--- 资料：${s.name} ---\n${s.text}`).join('\n\n');
}

/** 全量已有报告（最新版）的完整文本（按预算）；可按 agentIds 过滤 */
export async function loadReportsText(
  projectId: string,
  opts: { agentIds?: AgentId[]; capTokens?: number } = {},
): Promise<string> {
  const capTokens = opts.capTokens ?? config.ctx.reportsTokens;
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
  return parts.length ? capTok(parts.join('\n\n'), capTokens) : '';
}

/** 某会话的完整对话历史（按 token 预算从尾部保留最近内容） */
export async function loadHistoryText(conversationId: string, capTokens = config.ctx.historyTokens): Promise<string> {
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
  // 从最近往前累计到 token 预算，保证保留最新对话
  const kept: string[] = [];
  let total = 0;
  for (let i = lines.length - 1; i >= 0; i--) {
    const t = estimateTokens(lines[i]);
    if (total + t > capTokens && kept.length) break;
    kept.unshift(lines[i]);
    total += t;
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
