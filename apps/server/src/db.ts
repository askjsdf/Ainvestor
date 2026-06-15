import { createDb, initSchema, schema } from '@ainvestor/db';
import { eq } from 'drizzle-orm';
import type {
  Project,
  Source,
  Run,
  RunNode,
  Report,
  Deliverable,
  Blocker,
  ChatMessage,
} from '@ainvestor/shared';
import { config } from './config';
import { hashPassword } from './auth';
import { uid, relativeTime } from './lib';

const { pg, db } = createDb(config.dataDir);
export { db, pg, schema };

export async function bootstrapDb(): Promise<void> {
  await initSchema(pg);
  await migrateConversations();
  const existing = await db.select().from(schema.organizations).limit(1);
  if (existing.length > 0) return;

  // 初始机构 + 管理员账户（首次启动时创建）
  await db.insert(schema.organizations).values({ id: 'org1', name: '我的投资机构', type: 'VC' });
  const userId = 'u1';
  await db.insert(schema.users).values({
    id: userId,
    name: '管理员',
    email: 'admin@ainvestor.ai',
    passwordHash: await hashPassword('ainvestor2024'),
    role: 'im',
    avatar: 'https://api.dicebear.com/9.x/notionists/svg?seed=admin&backgroundColor=c7d2fe',
  });
  await db.insert(schema.staff).values({ id: uid(), orgId: 'org1', userId, status: 'active' });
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

export { eq };
