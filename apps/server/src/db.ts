import { createDb, initSchema, schema } from '@ainvestor/db';
import { and, eq } from 'drizzle-orm';
import { existsSync, readFileSync } from 'node:fs';
import type {
  Project,
  Source,
  Run,
  RunNode,
  Report,
  Deliverable,
  Blocker,
  ChatMessage,
  Conversation,
} from '@ainvestor/shared';
import { config } from './config';
import { hashPassword } from './auth';
import { uid, relativeTime } from './lib';

const { pg, db } = createDb(config.dataDir);
export { db, pg, schema };

/** 路由层项目归属校验：命中返回项目行（含 activeRunId），否则 null。 */
export async function projectOwnedBy(projectId: string, orgId: string) {
  const [p] = await db
    .select({ id: schema.projects.id, activeRunId: schema.projects.activeRunId })
    .from(schema.projects)
    .where(and(eq(schema.projects.id, projectId), eq(schema.projects.orgId, orgId)))
    .limit(1);
  return p ?? null;
}

export async function bootstrapDb(): Promise<void> {
  await initSchema(pg);
  await migrateConversations();
  await reconcileInterrupted();
  await seedInviteCodes();
  await ensureAdmin();
}

/**
 * 启动对账：进程重启会丢失内存态（解析/工作流在途任务）。把卡在中间态的记录收尾，
 * 避免重启（含升级部署）后资料永远"解析中"、运行永远"running"。幂等。
 */
async function reconcileInterrupted(): Promise<void> {
  await pg.exec(`
    UPDATE sources SET parse_status = 'failed' WHERE parse_status = 'pending';
    UPDATE runs SET status = 'error' WHERE status = 'running';
    UPDATE run_nodes SET status = 'error' WHERE status IN ('running', 'pending');
  `);
}

/** 从种子文件幂等导入邀请码（一行一个；# 开头为注释）。已存在的码不动（保留 used 状态）。 */
async function seedInviteCodes(): Promise<void> {
  const file = config.inviteSeedFile;
  if (!file || !existsSync(file)) return;
  const codes = readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .map((l) => l.trim().toUpperCase())
    .filter((l) => l && !l.startsWith('#'));
  let added = 0;
  for (const code of codes) {
    const r = await db.insert(schema.inviteCodes).values({ code, note: 'seed' }).onConflictDoNothing().returning({ code: schema.inviteCodes.code });
    if (r.length) added++;
  }
  if (codes.length) console.log(`[db] 邀请码种子：文件含 ${codes.length} 个，新增 ${added} 个（其余已存在）`);
}

/**
 * 管理员账号处理（堵默认口令后门）：
 * - 设了 ADMIN_PASSWORD：存在则重置其密码（覆盖泄露的旧默认口令），不存在则创建。
 * - 没设 ADMIN_PASSWORD：生产环境不创建默认管理员（避免公开口令后门）；开发环境用便捷默认口令。
 */
async function ensureAdmin(): Promise<void> {
  const email = config.adminEmail;
  const password = config.adminPassword || (config.isProd ? '' : 'ainvestor2024');
  if (!password) {
    console.warn('[db] 生产环境未设 ADMIN_PASSWORD：跳过默认管理员创建（如需管理员请在 .env.local 设置 ADMIN_PASSWORD 后重启）');
    return;
  }
  const [existing] = await db.select().from(schema.users).where(eq(schema.users.email, email)).limit(1);
  if (existing) {
    // 重置密码（幂等）——把线上历史遗留的 admin/ainvestor2024 后门覆盖掉
    await db.update(schema.users).set({ passwordHash: await hashPassword(password) }).where(eq(schema.users.id, existing.id));
    console.log(`[db] 已重置管理员密码：${email}`);
    return;
  }
  const orgId = uid('org_');
  const userId = uid('u_');
  await db.insert(schema.organizations).values({ id: orgId, name: '我的投资机构', type: 'VC' });
  await db.insert(schema.users).values({
    id: userId,
    name: '管理员',
    email,
    passwordHash: await hashPassword(password),
    role: 'im',
    avatar: 'https://api.dicebear.com/9.x/notionists/svg?seed=admin&backgroundColor=c7d2fe',
  });
  await db.insert(schema.staff).values({ id: uid(), orgId, userId, status: 'active' });
  console.log(`[db] 已创建管理员账号：${email}`);
}

/**
 * 迁移到"双对话域"架构（幂等，每次启动跑）：
 * ① 为每个项目确保一条 team 会话；② 把历史 chat/reports/deliverables 归入 team 会话。
 * team 会话 id 约定为 `team_<projectId>`（见 shared.teamConversationId）。
 */
async function migrateConversations(): Promise<void> {
  await pg.exec(`
    INSERT INTO conversations (id, project_id, kind)
      SELECT 'team_' || id, id, 'team' FROM projects
    ON CONFLICT (id) DO NOTHING;
    UPDATE chat_messages SET conversation_id = 'team_' || project_id
      WHERE conversation_id IS NULL OR conversation_id = '';
    UPDATE reports SET conversation_id = 'team_' || project_id
      WHERE conversation_id IS NULL;
    UPDATE deliverables SET conversation_id = 'team_' || project_id
      WHERE conversation_id IS NULL;
  `);

  // 固定流程游标回填：为存量项目按「已产出的最远阶段」初始化 current_stage（仅 NULL 行，幂等）。
  // 新项目由创建接口写入 background_check，不受影响。尽调已拆为 5 个节点。
  await pg.exec(`
    UPDATE projects p SET current_stage = (
      CASE
        WHEN EXISTS(SELECT 1 FROM reports r WHERE r.project_id=p.id AND r.kind='memo' AND r.status='ready') THEN 'gen_memo'
        WHEN EXISTS(SELECT 1 FROM reports r WHERE r.project_id=p.id AND r.agent_id='investment_manager' AND r.status='ready') THEN 'ic_decision'
        WHEN EXISTS(SELECT 1 FROM reports r WHERE r.project_id=p.id AND r.agent_id='devils_advocate' AND r.status='ready') THEN 'devils_advocate'
        WHEN EXISTS(SELECT 1 FROM reports r WHERE r.project_id=p.id AND r.agent_id='investment_analyst' AND r.status='ready') THEN 'investment_analysis'
        WHEN EXISTS(SELECT 1 FROM reports r WHERE r.project_id=p.id AND r.agent_id='financial_analyst' AND r.status='ready') THEN 'dd_financial'
        WHEN EXISTS(SELECT 1 FROM reports r WHERE r.project_id=p.id AND r.agent_id='legal_expert' AND r.status='ready') THEN 'dd_legal'
        WHEN EXISTS(SELECT 1 FROM reports r WHERE r.project_id=p.id AND r.agent_id='market_researcher' AND r.status='ready') THEN 'dd_market'
        WHEN EXISTS(SELECT 1 FROM reports r WHERE r.project_id=p.id AND r.agent_id='business_analyst' AND r.status='ready') THEN 'dd_business'
        WHEN EXISTS(SELECT 1 FROM reports r WHERE r.project_id=p.id AND r.agent_id='tech_savvy_master' AND r.status='ready') THEN 'dd_tech'
        WHEN EXISTS(SELECT 1 FROM reports r WHERE r.project_id=p.id AND r.agent_id='preliminary_screening' AND r.status='ready') THEN 'preliminary_screening'
        ELSE 'background_check'
      END)
    WHERE current_stage IS NULL;
    -- 旧游标 due_diligence（已拆分）→ 映射到技术尽调
    UPDATE projects SET current_stage='dd_tech' WHERE current_stage='due_diligence';
  `);

  // 文档版本归组：把历史 reports 按 (project, agent, kind) 归为同一 lineage，按时间排版本号，最新一版 is_latest
  await pg.exec(`
    WITH ranked AS (
      SELECT id,
        first_value(id) OVER w AS lin,
        row_number() OVER w AS ver,
        (row_number() OVER (PARTITION BY project_id, agent_id, kind, title ORDER BY created_at DESC) = 1) AS latest
      FROM reports
      WINDOW w AS (PARTITION BY project_id, agent_id, kind, title ORDER BY created_at)
    )
    UPDATE reports r
      SET lineage_id = ranked.lin, version = ranked.ver, is_latest = ranked.latest
      FROM ranked
      WHERE r.id = ranked.id AND r.lineage_id IS NULL;
  `);
}

// ---- DTO 映射（row → 前端 domain 类型）----

type ProjectRow = typeof schema.projects.$inferSelect;
type SourceRow = typeof schema.sources.$inferSelect;

export function toProjectDTO(r: ProjectRow): Project {
  return {
    id: r.id,
    orgId: r.orgId,
    name: r.name,
    industry: r.industry,
    financingRound: r.financingRound,
    stage: r.stage,
    riskLevel: r.riskLevel,
    aiConfidence: r.aiConfidence,
    description: r.description,
    factCard: r.factCard ?? undefined,
    overview: r.overview ?? undefined,
    currentStage: r.currentStage ?? 'background_check',
    owner: r.ownerName,
    updatedAt: relativeTime(r.updatedAt),
    radar: r.radar,
    sourceCount: r.sourceCount,
    analyzedPercent: r.analyzedPercent,
    activeRunId: r.activeRunId ?? undefined,
  };
}

export function toSourceDTO(r: SourceRow): Source {
  return {
    id: r.id,
    projectId: r.projectId,
    name: r.name,
    kind: r.kind as Source['kind'],
    size: r.size,
    uploadedAt: relativeTime(r.createdAt),
    parseStatus: (r.parseStatus as Source['parseStatus']) ?? undefined,
    generatedByAgentId: r.generatedByAgentId ?? undefined,
  };
}

export function toRunNodeDTO(r: typeof schema.runNodes.$inferSelect): RunNode {
  return {
    id: r.id,
    workflowId: r.workflowId,
    title: r.title,
    status: r.status,
    agentIds: r.agentIds,
    progress: r.progress,
    startedAt: r.startedAt?.toISOString(),
    completedAt: r.completedAt?.toISOString(),
  };
}

export function toRunDTO(r: typeof schema.runs.$inferSelect, nodes: RunNode[]): Run {
  return { id: r.id, projectId: r.projectId, status: r.status, nodes, createdAt: r.createdAt.toISOString() };
}

export function toReportDTO(r: typeof schema.reports.$inferSelect): Report {
  return {
    id: r.id,
    projectId: r.projectId,
    runId: r.runId,
    agentId: r.agentId,
    kind: (r.kind ?? 'report') as Report['kind'],
    content: r.content ?? undefined,
    lineageId: r.lineageId ?? undefined,
    version: r.version ?? 1,
    isLatest: r.isLatest ?? true,
    title: r.title,
    markdown: r.markdown,
    scores: r.scores ?? undefined,
    radar: r.radar ?? undefined,
    totalScore: r.totalScore ?? undefined,
    conclusion: r.conclusion ?? undefined,
    conversationId: r.conversationId ?? undefined,
    references: r.references ?? undefined,
    internalRefs: r.internalRefs ?? undefined,
    trace: (r.trace as Report['trace']) ?? undefined,
    status: r.status as Report['status'],
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

export function toDeliverableDTO(r: typeof schema.deliverables.$inferSelect): Deliverable {
  return {
    id: r.id,
    projectId: r.projectId,
    name: r.name,
    kind: r.kind as Deliverable['kind'],
    status: r.status as Deliverable['status'],
    progress: r.progress,
    updatedAt: relativeTime(r.updatedAt),
    reportId: r.reportId ?? undefined,
    conversationId: r.conversationId ?? undefined,
  };
}

export function toBlockerDTO(r: typeof schema.blockers.$inferSelect): Blocker {
  return {
    id: r.id,
    projectId: r.projectId,
    agentId: r.agentId,
    kind: r.kind as Blocker['kind'],
    description: r.description,
    priority: r.priority as Blocker['priority'],
    status: r.status as Blocker['status'],
    recommendedAction: r.recommendedAction ?? undefined,
  };
}

export function toChatDTO(r: typeof schema.chatMessages.$inferSelect): ChatMessage {
  return {
    id: r.id,
    projectId: r.projectId,
    conversationId: r.conversationId,
    authorType: r.authorType as ChatMessage['authorType'],
    agentId: r.agentId ?? undefined,
    mentions: r.mentions ?? undefined,
    content: r.content,
    createdAt: r.createdAt.toISOString(),
  };
}

export function toConversationDTO(r: typeof schema.conversations.$inferSelect): Conversation {
  return {
    id: r.id,
    projectId: r.projectId,
    kind: r.kind as Conversation['kind'],
    agentId: r.agentId ?? undefined,
    title: r.title ?? undefined,
    members: r.members ?? undefined,
    createdAt: r.createdAt.toISOString(),
  };
}

export { eq };
