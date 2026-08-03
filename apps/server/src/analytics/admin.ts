/**
 * 运营后台数据聚合（全部经 API，绝不直连库外进程）。
 * 核心指标尽量从业务表派生；行为/摩擦事件读 analytics_events。
 */
import { and, asc, count, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import { AGENTS, parseConversationId, stageTitle, type AgentId } from '@ainvestor/shared';
import { db, schema } from '../db';
import { getBalances } from '../runtime/opsProbe';
import { busySnapshot } from '../runtime/runLifecycle';
import { recentCtx, ctxBudgetOverview } from '../runtime/ctxObs';

const DAY = 24 * 60 * 60 * 1000;
const num = (v: unknown) => Number(v ?? 0);
async function scalar(q: Promise<{ n: unknown }[]>): Promise<number> {
  const r = await q;
  return num(r[0]?.n);
}

/** 顶部 KPI */
export async function getOverview() {
  const now = Date.now();
  const cut1 = new Date(now - DAY);
  const cut7 = new Date(now - 7 * DAY);
  const cut30 = new Date(now - 30 * DAY);
  const { organizations: O, users: U, projects: P, reports: R, creditLedger: L, analyticsEvents: E } = schema;

  const [
    totalAccounts, newAccounts7d, newAccounts30d,
    activeToday, active7d, active30d,
    totalProjects, totalReports, reports7d,
    gateBlocks7d,
  ] = await Promise.all([
    scalar(db.select({ n: count() }).from(O)),
    scalar(db.select({ n: count() }).from(U).where(gte(U.createdAt, cut7))),
    scalar(db.select({ n: count() }).from(U).where(gte(U.createdAt, cut30))),
    scalar(db.select({ n: count() }).from(U).where(gte(U.lastActiveAt, cut1))),
    scalar(db.select({ n: count() }).from(U).where(gte(U.lastActiveAt, cut7))),
    scalar(db.select({ n: count() }).from(U).where(gte(U.lastActiveAt, cut30))),
    scalar(db.select({ n: count() }).from(P)),
    scalar(db.select({ n: count() }).from(R).where(eq(R.status, 'ready'))),
    scalar(db.select({ n: count() }).from(R).where(and(eq(R.status, 'ready'), gte(R.updatedAt, cut7)))),
    scalar(db.select({ n: count() }).from(E).where(and(eq(E.event, 'credits.gate_blocked'), gte(E.ts, cut7)))),
  ]);

  const [creditsRow] = await db
    .select({
      spent: sql<number>`coalesce(sum(case when ${L.delta} < 0 then -${L.delta} else 0 end),0)`,
      granted: sql<number>`coalesce(sum(case when ${L.delta} > 0 then ${L.delta} else 0 end),0)`,
    })
    .from(L);

  // 成本：LLM token 总量 + 微信搜索次数（真金）
  const [tokRow] = await db.select({ t: sql<number>`coalesce(sum((${E.props}->>'total')::numeric),0)` }).from(E).where(eq(E.event, 'llm.usage'));
  const wechatCalls = await scalar(db.select({ n: count() }).from(E).where(and(eq(E.event, 'search.called'), sql`${E.props}->>'provider' = 'wechat'`)));

  return {
    totalAccounts, newAccounts7d, newAccounts30d,
    activeToday, active7d, active30d,
    totalProjects, totalReports, reports7d,
    creditsSpent: num(creditsRow?.spent), creditsGranted: num(creditsRow?.granted),
    gateBlocks7d,
    totalTokens: num(tokRow?.t), wechatCalls,
    // 上下文用量观测（P3）：当前预算配置 + 最近若干次上下文注入画像（含截断计数）
    ctx: { budget: ctxBudgetOverview(), recent: recentCtx(30) },
  };
}

// ─── 账号运行时间线（运维可观测 v2）─────────────────────────────────────────
// 复用已有事件溯源：event_log(按项目) + analytics_events(ext.error/llm.fallback) 合并成
// 一条可读、可按级别过滤的诊断时间线。运营据此下钻到"某账号某项目某次运行哪步出问题"，
// 不必再 SSH grep / 重启挂日志。（不新建日志表——大部分诊断已在 event_log 里。）

type TLLevel = 'info' | 'warn' | 'error';
type TLSource = 'run' | 'stage' | 'overview' | 'research' | 'search' | 'llm' | 'chat' | 'system';
export interface TimelineEntry {
  at: string;
  level: TLLevel;
  source: TLSource;
  title: string;
  detail?: string;
  runId?: string;
}
const LEVEL_RANK: Record<TLLevel, number> = { info: 0, warn: 1, error: 2 };
const hasDegrade = (t: string) => /降级|失败|未能|错误/.test(t);

/** event_log 一条 → 时间线条目（返回 null = 该事件对运维定位无价值，跳过以降噪） */
function mapLogEvent(row: { type: string; payload: any; createdAt: Date | null }): TimelineEntry | null {
  const p = row.payload ?? {};
  const at = (typeof p.at === 'string' ? p.at : row.createdAt?.toISOString()) ?? new Date().toISOString();
  switch (row.type) {
    case 'run.started': return { at, level: 'info', source: 'run', title: '运行开始', runId: p.runId };
    case 'run.completed': return { at, level: 'info', source: 'run', title: '运行完成', runId: p.runId };
    case 'run.failed': {
      const reason = p.reason;
      const label = reason === 'timeout' ? '超时' : reason === 'stopped' ? '用户停止' : '失败';
      return { at, level: reason === 'stopped' ? 'info' : 'error', source: 'run', title: `运行终止 · ${label}${p.kind ? ' · ' + stageTitle(p.kind) : ''}`, detail: p.message, runId: p.runId };
    }
    case 'agent.output': {
      const r = p.report ?? {};
      if (r.status === 'error') return { at, level: 'error', source: 'research', title: `报告失败 · ${r.title ?? ''}`, detail: String(r.markdown || r.conclusion || '').slice(0, 500), runId: r.runId };
      if (r.status === 'ready') return { at, level: 'info', source: 'research', title: `报告完成 · ${r.title ?? ''}${r.totalScore != null ? ` (评分 ${r.totalScore})` : ''}`, runId: r.runId };
      return null; // streaming/skeleton 骨架事件降噪
    }
    case 'overview.progress': {
      const s = p.step ?? {};
      const txt = String(s.text ?? '');
      const level: TLLevel = s.kind === 'error' ? 'error' : (s.kind === 'conflict' || hasDegrade(txt)) ? 'warn' : 'info';
      return { at, level, source: 'overview', title: `[${p.moduleKey ?? ''}] ${txt}` };
    }
    case 'research.progress': {
      const s = p.step ?? {};
      return { at, level: s.kind === 'error' ? 'error' : 'info', source: 'research', title: `[${p.agentId ?? ''}] ${String(s.text ?? '')}` };
    }
    case 'overview.updated': return { at, level: 'info', source: 'overview', title: `总览更新 · ${p.status ?? ''}` };
    case 'stage.changed': return { at, level: 'info', source: 'stage', title: `进入阶段 · ${stageTitle(p.currentStage) || p.currentStage || ''}` };
    case 'pipeline.auto': return { at, level: 'info', source: 'run', title: `一键全流程 · ${p.status ?? ''}${p.stage ? ' · ' + (stageTitle(p.stage) || p.stage) : ''}` };
    case 'blocker.raised': return { at, level: 'warn', source: 'system', title: `阻塞 · ${p.blocker?.description ?? ''}` };
    case 'chat.message': {
      const m = p.message ?? {};
      if (m.authorType !== 'system') return null; // 只留系统消息(承载失败/超时/停止提示)，用户/专家对话降噪
      return { at, level: /失败|超时|停止|不足|请稍候|异常/.test(String(m.content ?? '')) ? 'warn' : 'info', source: 'system', title: String(m.content ?? '') };
    }
    default: return null; // node.*/agent.status/agent.token/deliverable 等对定位价值低，跳过
  }
}

/** analytics_events 一条(仅取 event_log 里没有的诊断) → 时间线条目 */
function mapAnalyticsEvent(e: { event: string; ts: Date | null; props: any }): TimelineEntry | null {
  const at = e.ts?.toISOString() ?? new Date().toISOString();
  const props = e.props ?? {};
  if (e.event === 'ext.error') {
    return { at, level: String(props.status) === '403' ? 'error' : 'warn', source: props.provider === 'deepseek' ? 'llm' : 'search',
      title: `外部调用异常 · ${props.provider ?? ''}${props.status ? ' HTTP ' + props.status : ''}${props.op ? ' · ' + props.op : ''}`, detail: props.note ? String(props.note) : undefined };
  }
  if (e.event === 'llm.fallback') return { at, level: 'warn', source: 'llm', title: '主模型失败，已切备用模型', detail: props.reason ? String(props.reason) : undefined };
  return null;
}

/** 某项目的运行时间线（倒序，按级别过滤）。默认最近 300 条合并事件。 */
export async function getProjectTimeline(projectId: string, opts?: { level?: string; limit?: number }): Promise<{ entries: TimelineEntry[]; truncated: boolean }> {
  const limit = Math.min(500, Math.max(20, opts?.limit ?? 300));
  const { eventLog: EL, analyticsEvents: E } = schema;
  const [logs, ana] = await Promise.all([
    db.select({ type: EL.type, payload: EL.payload, createdAt: EL.createdAt })
      .from(EL).where(eq(EL.projectId, projectId)).orderBy(desc(EL.seq)).limit(limit + 100),
    db.select({ event: E.event, ts: E.ts, props: E.props })
      .from(E).where(and(eq(E.projectId, projectId), inArray(E.event, ['ext.error', 'llm.fallback']))).orderBy(desc(E.ts)).limit(200),
  ]);
  const entries: TimelineEntry[] = [];
  for (const r of logs) { const m = mapLogEvent(r as { type: string; payload: any; createdAt: Date | null }); if (m) entries.push(m); }
  for (const e of ana) { const m = mapAnalyticsEvent(e as { event: string; ts: Date | null; props: any }); if (m) entries.push(m); }
  entries.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0)); // 时间倒序
  const minRank = LEVEL_RANK[(opts?.level as TLLevel)] ?? 0;
  const filtered = minRank > 0 ? entries.filter((e) => LEVEL_RANK[e.level] >= minRank) : entries;
  return { entries: filtered.slice(0, limit), truncated: filtered.length > limit };
}

/** 运维健康看板（稳定性方案 L1.1）：运行成功率 + 外部依赖健康 + 余额 + 当前在跑。 */
export async function getOpsHealth() {
  const now = Date.now();
  const cut24 = new Date(now - DAY);
  const cut7 = new Date(now - 7 * DAY);
  const E = schema.analyticsEvents;
  const provOf = sql<string>`${E.props}->>'provider'`;

  // 运行结局（24h）：run.finished 事件按 outcome 分组
  const runRows = await db
    .select({ k: sql<string>`${E.props}->>'outcome'`, n: count() })
    .from(E)
    .where(and(eq(E.event, 'run.finished'), gte(E.ts, cut24)))
    .groupBy(sql`${E.props}->>'outcome'`);
  const runs = { done: 0, failed: 0, timeout: 0, stopped: 0 } as Record<string, number>;
  for (const r of runRows) if (r.k && r.k in runs) runs[r.k] = num(r.n);
  const runsTotal = runs.done + runs.failed + runs.timeout + runs.stopped;
  const runFailRate = runsTotal ? Math.round(((runs.failed + runs.timeout) / runsTotal) * 100) : 0;

  const [reportsFailed24h, reportsFailed7d, bochaCalls24h, wechatCalls24h, llmCalls24h] = await Promise.all([
    scalar(db.select({ n: count() }).from(E).where(and(eq(E.event, 'report.failed'), gte(E.ts, cut24)))),
    scalar(db.select({ n: count() }).from(E).where(and(eq(E.event, 'report.failed'), gte(E.ts, cut7)))),
    scalar(db.select({ n: count() }).from(E).where(and(eq(E.event, 'search.called'), sql`${E.props}->>'provider' = 'bocha'`, gte(E.ts, cut24)))),
    scalar(db.select({ n: count() }).from(E).where(and(eq(E.event, 'search.called'), sql`${E.props}->>'provider' = 'wechat'`, gte(E.ts, cut24)))),
    scalar(db.select({ n: count() }).from(E).where(and(eq(E.event, 'llm.usage'), gte(E.ts, cut24)))),
  ]);

  // 外部错误（24h）按 provider 分组
  const errRows = await db
    .select({ p: provOf, n: count() })
    .from(E)
    .where(and(eq(E.event, 'ext.error'), gte(E.ts, cut24)))
    .groupBy(provOf);
  const errBy: Record<string, number> = {};
  for (const r of errRows) if (r.p) errBy[r.p] = num(r.n);

  const external = [
    { provider: 'deepseek', label: 'DeepSeek (LLM)', calls24h: llmCalls24h, errors24h: errBy['deepseek'] || 0 },
    { provider: 'bocha', label: '博查搜索', calls24h: bochaCalls24h, errors24h: errBy['bocha'] || 0 },
    { provider: 'wechat', label: '微信搜索', calls24h: wechatCalls24h, errors24h: errBy['wechat'] || 0 },
  ];

  return {
    runs: { window: '24h', total: runsTotal, ...runs, failRate: runFailRate },
    reportsFailed24h,
    reportsFailed7d,
    external,
    balances: getBalances(),
    busy: busySnapshot(),
    generatedAt: new Date().toISOString(),
  };
}

/** 账号列表（每账号一行：邮箱/活跃/积分/项目数/报告数/消耗） */
export async function getAccounts() {
  const { organizations: O, users: U, staff: S, projects: P, reports: R, creditLedger: L } = schema;

  const [orgs, staffUsers, projCounts, repCounts, spentByOrg] = await Promise.all([
    db.select({ id: O.id, name: O.name, credits: O.credits, createdAt: O.createdAt }).from(O),
    db.select({ orgId: S.orgId, email: U.email, uname: U.name, userId: U.id, lastActiveAt: U.lastActiveAt, userCreatedAt: U.createdAt })
      .from(S).innerJoin(U, eq(S.userId, U.id)),
    db.select({ orgId: P.orgId, n: count() }).from(P).groupBy(P.orgId),
    db.select({ orgId: P.orgId, n: count() }).from(R).innerJoin(P, eq(R.projectId, P.id)).where(eq(R.status, 'ready')).groupBy(P.orgId),
    db.select({ orgId: L.orgId, s: sql<number>`coalesce(sum(case when ${L.delta} < 0 then -${L.delta} else 0 end),0)` }).from(L).groupBy(L.orgId),
  ]);

  const userByOrg = new Map(staffUsers.map((s) => [s.orgId, s]));
  const projByOrg = new Map(projCounts.map((r) => [r.orgId, num(r.n)]));
  const repByOrg = new Map(repCounts.map((r) => [r.orgId, num(r.n)]));
  const spentMap = new Map(spentByOrg.map((r) => [r.orgId, num(r.s)]));

  return orgs
    .map((o) => {
      const u = userByOrg.get(o.id);
      return {
        orgId: o.id,
        orgName: o.name,
        email: u?.email ?? '',
        userName: u?.uname ?? '',
        credits: o.credits,
        projects: projByOrg.get(o.id) ?? 0,
        reports: repByOrg.get(o.id) ?? 0,
        creditsSpent: spentMap.get(o.id) ?? 0,
        lastActiveAt: u?.lastActiveAt?.toISOString() ?? null,
        registeredAt: (u?.userCreatedAt ?? o.createdAt)?.toISOString() ?? null,
      };
    })
    .sort((a, b) => (b.lastActiveAt ?? '').localeCompare(a.lastActiveAt ?? ''));
}

/** 单账号下钻：项目 + 报告 + 流水 + 行为 + 会话索引(按需取消息) + 文档 + 成本 */
export async function getAccountDetail(orgId: string) {
  const { organizations: O, users: U, staff: S, projects: P, reports: R, creditLedger: L, analyticsEvents: E, chatMessages: C, sources: SRC, conversations: CV } = schema;
  const [org] = await db.select().from(O).where(eq(O.id, orgId)).limit(1);
  if (!org) return null;
  const [u] = await db.select({ email: U.email, name: U.name, lastActiveAt: U.lastActiveAt, createdAt: U.createdAt })
    .from(S).innerJoin(U, eq(S.userId, U.id)).where(eq(S.orgId, orgId)).limit(1);

  const projRows = await db.select({ id: P.id, name: P.name, industry: P.industry, currentStage: P.currentStage, analyzedPercent: P.analyzedPercent, createdAt: P.createdAt })
    .from(P).where(eq(P.orgId, orgId)).orderBy(desc(P.createdAt)).limit(50);
  const projIds = projRows.map((p) => p.id);
  const nameById = new Map(projRows.map((p) => [p.id, p.name]));
  const noProj = projIds.length === 0;

  const [reports, ledger, events, convRows, customConvs, sources, costRow, searchRows] = await Promise.all([
    db.select({ id: R.id, projectId: R.projectId, title: R.title, agentId: R.agentId, kind: R.kind, status: R.status, createdAt: R.createdAt })
      .from(R).innerJoin(P, eq(R.projectId, P.id)).where(eq(P.orgId, orgId)).orderBy(desc(R.createdAt)).limit(80),
    db.select().from(L).where(eq(L.orgId, orgId)).orderBy(desc(L.createdAt)).limit(60),
    db.select({ ts: E.ts, event: E.event, projectId: E.projectId, props: E.props }).from(E)
      .where(and(eq(E.orgId, orgId), sql`${E.event} not in ('llm.usage','search.called')`)).orderBy(desc(E.ts)).limit(200),
    // 会话索引：按 (项目,会话) 聚合条数与最近时间（不取正文，正文按需拉）
    noProj ? Promise.resolve([] as { projectId: string; conversationId: string; n: unknown; last: string }[])
      : db.select({ projectId: C.projectId, conversationId: C.conversationId, n: count(), last: sql<string>`max(${C.createdAt})` })
          .from(C).where(inArray(C.projectId, projIds)).groupBy(C.projectId, C.conversationId),
    noProj ? Promise.resolve([]) : db.select({ id: CV.id, title: CV.title, members: CV.members }).from(CV).where(inArray(CV.projectId, projIds)),
    noProj ? Promise.resolve([]) : db.select({ id: SRC.id, projectId: SRC.projectId, name: SRC.name, kind: SRC.kind, size: SRC.size, parseStatus: SRC.parseStatus, generatedByAgentId: SRC.generatedByAgentId, storageKey: SRC.storageKey, createdAt: SRC.createdAt })
      .from(SRC).where(inArray(SRC.projectId, projIds)).orderBy(desc(SRC.createdAt)).limit(200),
    noProj ? Promise.resolve([{ t: 0 }]) : db.select({ t: sql<number>`coalesce(sum((${E.props}->>'total')::numeric),0)` }).from(E).where(and(eq(E.event, 'llm.usage'), inArray(E.projectId, projIds))),
    noProj ? Promise.resolve([] as { provider: unknown; n: unknown }[]) : db.select({ provider: sql<string>`${E.props}->>'provider'`, n: count() }).from(E).where(and(eq(E.event, 'search.called'), inArray(E.projectId, projIds))).groupBy(sql`${E.props}->>'provider'`),
  ]);

  const customTitle = new Map(customConvs.map((c) => [c.id, c.title || (c.members ?? []).map((m) => AGENTS[m]?.nickname).filter(Boolean).slice(0, 2).join('、') || '群聊']));
  const convName = (projectId: string, cid: string): { kind: string; name: string } => {
    const k = parseConversationId(projectId, cid);
    if (k.kind === 'team') return { kind: 'team', name: '综合对话' };
    if (k.kind === 'private') return { kind: 'private', name: AGENTS[k.agentId as AgentId]?.nickname ?? (k.agentId ?? '专家') };
    return { kind: 'custom', name: customTitle.get(cid) ?? '群聊' };
  };
  // 会话索引按项目分组
  const convByProject: Record<string, { conversationId: string; kind: string; name: string; count: number; lastAt: string | null }[]> = {};
  for (const r of convRows) {
    const meta = convName(r.projectId, r.conversationId);
    (convByProject[r.projectId] ??= []).push({ conversationId: r.conversationId, kind: meta.kind, name: meta.name, count: num(r.n), lastAt: r.last ? new Date(r.last).toISOString() : null });
  }
  for (const k of Object.keys(convByProject)) convByProject[k].sort((a, b) => (b.lastAt ?? '').localeCompare(a.lastAt ?? ''));

  const wechat = num(searchRows.find((r) => r.provider === 'wechat')?.n);
  const bocha = num(searchRows.find((r) => r.provider === 'bocha')?.n);

  return {
    orgId, orgName: org.name, credits: org.credits, sectors: org.sectors ?? [],
    user: u ? { email: u.email, name: u.name, lastActiveAt: u.lastActiveAt?.toISOString() ?? null, registeredAt: u.createdAt?.toISOString() ?? null } : null,
    projects: projRows.map((p) => ({ ...p, createdAt: p.createdAt?.toISOString() ?? null })),
    reports: reports.map((r) => ({ id: r.id, projectId: r.projectId, projectName: nameById.get(r.projectId) ?? '', title: r.title, agentId: r.agentId, kind: r.kind, status: r.status, createdAt: r.createdAt?.toISOString() ?? null })),
    ledger: ledger.map((l) => ({ delta: l.delta, reason: l.reason, balanceAfter: l.balanceAfter, createdAt: l.createdAt?.toISOString() ?? null })),
    events: events.map((e) => ({ ts: e.ts?.toISOString() ?? null, event: e.event, projectId: e.projectId, props: e.props })),
    conversationsByProject: convByProject,
    sources: sources.map((s) => ({ id: s.id, projectId: s.projectId, projectName: nameById.get(s.projectId) ?? '', name: s.name, kind: s.kind, size: s.size, parseStatus: s.parseStatus, aiGenerated: !!s.generatedByAgentId, downloadable: !!s.storageKey, createdAt: s.createdAt?.toISOString() ?? null })),
    cost: { tokens: num(costRow[0]?.t), wechatCalls: wechat, bochaCalls: bocha, wechatCostYuan: (wechat * 0.1).toFixed(1) },
  };
}

/** 按需取某会话完整消息（时间正序，供聊天阅读） */
export async function getConversationMessages(conversationId: string) {
  const { chatMessages: C } = schema;
  const rows = await db.select({ authorType: C.authorType, agentId: C.agentId, content: C.content, createdAt: C.createdAt })
    .from(C).where(eq(C.conversationId, conversationId)).orderBy(asc(C.createdAt)).limit(500);
  return rows.map((m) => ({
    authorType: m.authorType,
    agentId: m.agentId,
    agentName: m.agentId ? (AGENTS[m.agentId as AgentId]?.nickname ?? m.agentId) : null,
    content: m.content,
    createdAt: m.createdAt?.toISOString() ?? null,
  }));
}

/** 近 N 天时序：每日注册 / 报告产出 / 登录数 */
export async function getTimeseries(days = 30) {
  const cut = new Date(Date.now() - days * DAY);
  const { users: U, reports: R, analyticsEvents: E } = schema;
  const dayExpr = (col: unknown) => sql<string>`to_char(date_trunc('day', ${col}), 'YYYY-MM-DD')`;

  const [regs, reps, logins] = await Promise.all([
    db.select({ d: dayExpr(U.createdAt), n: count() }).from(U).where(gte(U.createdAt, cut)).groupBy(dayExpr(U.createdAt)),
    db.select({ d: dayExpr(R.updatedAt), n: count() }).from(R).where(and(eq(R.status, 'ready'), gte(R.updatedAt, cut))).groupBy(dayExpr(R.updatedAt)),
    db.select({ d: dayExpr(E.ts), n: count() }).from(E).where(and(eq(E.event, 'user.logged_in'), gte(E.ts, cut))).groupBy(dayExpr(E.ts)),
  ]);

  const map = (rows: { d: string; n: unknown }[]) => new Map(rows.map((r) => [r.d, num(r.n)]));
  const rM = map(regs), pM = map(reps), lM = map(logins);
  const out: { date: string; registrations: number; reports: number; logins: number }[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const dt = new Date(Date.now() - i * DAY);
    const key = dt.toISOString().slice(0, 10);
    out.push({ date: key, registrations: rM.get(key) ?? 0, reports: pM.get(key) ?? 0, logins: lM.get(key) ?? 0 });
  }
  return out;
}

// ─── 邀请码管理（运营后台）──────────────────────────────────────────────────
type InviteStatus = 'all' | 'available' | 'used' | 'expired';
const INV_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 去掉易混的 O/0/I/1
function genInviteCode(): string {
  const seg = () => Array.from({ length: 4 }, () => INV_ALPHABET[Math.floor(Math.random() * INV_ALPHABET.length)]).join('');
  return `AINV-${seg()}-${seg()}`;
}

/** 列出邀请码 + 汇总（可按状态/关键词过滤）；已用码带使用者邮箱 */
export async function listInvites(status: InviteStatus = 'all', q = '') {
  const { inviteCodes: I, users: U } = schema;
  const rows = await db
    .select({
      code: I.code, note: I.note, createdAt: I.createdAt, expiresAt: I.expiresAt,
      usedAt: I.usedAt, usedByEmail: U.email, usedByName: U.name,
    })
    .from(I)
    .leftJoin(U, eq(I.usedByUserId, U.id))
    .orderBy(desc(I.createdAt));
  const now = Date.now();
  const withStatus = rows.map((r) => ({
    ...r,
    status: r.usedAt ? 'used' : (r.expiresAt && r.expiresAt.getTime() < now ? 'expired' : 'available'),
  }));
  const summary = {
    total: withStatus.length,
    available: withStatus.filter((r) => r.status === 'available').length,
    used: withStatus.filter((r) => r.status === 'used').length,
    expired: withStatus.filter((r) => r.status === 'expired').length,
  };
  let list = withStatus;
  if (status !== 'all') list = list.filter((r) => r.status === status);
  const s = q.trim().toLowerCase();
  if (s) list = list.filter((r) => r.code.toLowerCase().includes(s) || (r.note || '').toLowerCase().includes(s) || (r.usedByEmail || '').toLowerCase().includes(s));
  return { summary, invites: list };
}

/** 新增邀请码：批量生成（count）或手动指定（codes）。已存在的码跳过。返回实际新建的码。 */
export async function createInvites(opts: { count?: number; codes?: string[]; note?: string }) {
  const note = (opts.note ?? '').trim() || 'admin';
  let candidates: string[] = [];
  if (opts.codes?.length) {
    candidates = [...new Set(opts.codes.map((c) => c.trim().toUpperCase()).filter(Boolean))];
  } else {
    const n = Math.min(200, Math.max(1, Math.floor(opts.count ?? 1)));
    const set = new Set<string>();
    let guard = 0;
    while (set.size < n && guard < n * 40) { set.add(genInviteCode()); guard++; }
    candidates = [...set];
  }
  const created: string[] = [];
  for (const code of candidates) {
    const r = await db.insert(schema.inviteCodes).values({ code, note }).onConflictDoNothing().returning({ code: schema.inviteCodes.code });
    if (r.length) created.push(r[0].code);
  }
  return { created, requested: candidates.length };
}

/** 删除未使用的邀请码（已使用的拒删，保留审计）。 */
export async function deleteInvite(code: string): Promise<'ok' | 'used' | 'notfound'> {
  const c = code.trim().toUpperCase();
  const [row] = await db.select({ usedAt: schema.inviteCodes.usedAt }).from(schema.inviteCodes).where(eq(schema.inviteCodes.code, c)).limit(1);
  if (!row) return 'notfound';
  if (row.usedAt) return 'used';
  await db.delete(schema.inviteCodes).where(eq(schema.inviteCodes.code, c));
  return 'ok';
}

// ─── 调试：取最近一个项目背景调查引用的外部来源（AI 检索后真正采用的结果）────────
export async function getLatestOverviewRefs() {
  const { projects: P } = schema;
  const rows = await db.select({ name: P.name, overview: P.overview, updatedAt: P.updatedAt })
    .from(P).orderBy(desc(P.updatedAt)).limit(30);
  const hit = rows.find((r) => r.overview && Object.keys((r.overview as any).modules || {}).length);
  if (!hit || !hit.overview) return null;
  const ov = hit.overview as any;
  const modules: { key: string; background: string; references: { n: number; title: string; url: string; site?: string }[] }[] = [];
  for (const [key, m] of Object.entries(ov.modules || {})) {
    const mm = m as any;
    modules.push({ key, background: mm.background?.text || '', references: mm.references || [] });
  }
  return { project: hit.name, completeness: ov.completeness, modules };
}
