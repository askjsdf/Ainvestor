/** Drizzle schema — 对应 后端架构设计_详细.md §8。半结构化数据用 jsonb。 */
import {
  pgTable,
  text,
  integer,
  real,
  boolean,
  timestamp,
  jsonb,
  bigint,
  numeric,
  index,
} from 'drizzle-orm/pg-core';
import type {
  RadarPoint,
  ScoreRow,
  AgentId,
  DocumentKind,
  DeckContent,
  ProjectStage,
  RiskLevel,
  RunStatus,
  RunNodeStatus,
  ProjectOverview,
} from '@ainvestor/shared';

export const organizations = pgTable('organizations', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  type: text('type').notNull().default('VC'),
  /** 账号积分余额（每账号=独立 org）。初始 500；每产出一份报告扣 5 */
  credits: integer('credits').notNull().default(500),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/** 积分流水（扣减/充值明细，设置-积分里展示） */
export const creditLedger = pgTable(
  'credit_ledger',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id').notNull(),
    delta: integer('delta').notNull(),
    reason: text('reason').notNull(), // 'report' | 'grant' | ...
    reportId: text('report_id'),
    projectId: text('project_id'),
    balanceAfter: integer('balance_after').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({ orgIdx: index('credit_ledger_org_idx').on(t.orgId) }),
);

export const users = pgTable('users', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  role: text('role').notNull().default('im'),
  avatar: text('avatar').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const staff = pgTable(
  'staff',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id').notNull(),
    userId: text('user_id').notNull(),
    status: text('status').notNull().default('active'),
    joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({ orgUserIdx: index('staff_org_user_idx').on(t.orgId, t.userId) }),
);

export const projects = pgTable(
  'projects',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id').notNull(),
    name: text('name').notNull(),
    industry: text('industry').notNull().default(''),
    financingRound: text('financing_round').notNull().default(''),
    stage: text('stage').$type<ProjectStage>().notNull().default('bp'),
    riskLevel: text('risk_level').$type<RiskLevel>().notNull().default('medium'),
    aiConfidence: integer('ai_confidence').notNull().default(0),
    description: text('description').notNull().default(''),
    /** AI 生成的项目档案卡（关键事实摘要，常驻注入各 agent） */
    factCard: text('fact_card'),
    /** 项目总览（背景调查产物，按模块分块） */
    overview: jsonb('overview').$type<ProjectOverview>(),
    /** 固定流程状态机游标（见 shared PIPELINE_STAGE_IDS）；NULL 视为 background_check */
    currentStage: text('current_stage'),
    ownerUserId: text('owner_user_id'),
    ownerName: text('owner_name').notNull().default(''),
    radar: jsonb('radar').$type<RadarPoint[]>().notNull().default([]),
    sourceCount: integer('source_count').notNull().default(0),
    analyzedPercent: integer('analyzed_percent').notNull().default(0),
    activeRunId: text('active_run_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({ orgIdx: index('projects_org_idx').on(t.orgId) }),
);

export const sources = pgTable(
  'sources',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id').notNull(),
    name: text('name').notNull(),
    kind: text('kind').notNull(),
    size: text('size').notNull().default(''),
    storageKey: text('storage_key'),
    parseStatus: text('parse_status').notNull().default('pending'),
    parsedText: text('parsed_text'),
    generatedByAgentId: text('generated_by_agent_id').$type<AgentId>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({ projIdx: index('sources_project_idx').on(t.projectId) }),
);

export const runs = pgTable('runs', {
  id: text('id').primaryKey(),
  projectId: text('project_id').notNull(),
  status: text('status').$type<RunStatus>().notNull().default('running'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const runNodes = pgTable(
  'run_nodes',
  {
    id: text('id').primaryKey(),
    runId: text('run_id').notNull(),
    workflowId: text('workflow_id').notNull(),
    title: text('title').notNull(),
    status: text('status').$type<RunNodeStatus>().notNull().default('pending'),
    agentIds: jsonb('agent_ids').$type<AgentId[]>().notNull().default([]),
    progress: integer('progress').notNull().default(0),
    startedAt: timestamp('started_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (t) => ({ runIdx: index('run_nodes_run_idx').on(t.runId) }),
);

export const reports = pgTable(
  'reports',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id').notNull(),
    runId: text('run_id').notNull(),
    agentId: text('agent_id').$type<AgentId>().notNull(),
    kind: text('kind').$type<DocumentKind>().notNull().default('report'),
    title: text('title').notNull(),
    markdown: text('markdown').notNull().default(''),
    content: jsonb('content').$type<DeckContent | null>(),
    scores: jsonb('scores').$type<ScoreRow[] | null>(),
    radar: jsonb('radar').$type<RadarPoint[] | null>(),
    totalScore: real('total_score'),
    conclusion: text('conclusion'),
    conversationId: text('conversation_id'),
    /** Deep research 引用来源（正文 [n] 指向） */
    references: jsonb('references').$type<{ n: number; title: string; url: string; site?: string }[] | null>(),
    /** Deep research 内部依据（BP 页码+摘要） */
    internalRefs: jsonb('internal_refs').$type<{ page: number; excerpt: string }[] | null>(),
    /** Deep research 思考过程（Gemini 式叙事块） */
    trace: jsonb('trace').$type<unknown[] | null>(),
    lineageId: text('lineage_id'),
    version: integer('version').notNull().default(1),
    isLatest: boolean('is_latest').notNull().default(true),
    status: text('status').notNull().default('draft'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({ projIdx: index('reports_project_idx').on(t.projectId) }),
);

export const deliverables = pgTable('deliverables', {
  id: text('id').primaryKey(),
  projectId: text('project_id').notNull(),
  name: text('name').notNull(),
  kind: text('kind').notNull(),
  status: text('status').notNull().default('generating'),
  progress: integer('progress').notNull().default(0),
  storageKey: text('storage_key'),
  reportId: text('report_id'),
  conversationId: text('conversation_id'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const blockers = pgTable('blockers', {
  id: text('id').primaryKey(),
  projectId: text('project_id').notNull(),
  agentId: text('agent_id').$type<AgentId>().notNull(),
  kind: text('kind').notNull(),
  description: text('description').notNull(),
  priority: text('priority').notNull().default('medium'),
  status: text('status').notNull().default('pending'),
  recommendedAction: text('recommended_action'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  resolvedAt: timestamp('resolved_at', { withTimezone: true }),
});

export const conversations = pgTable(
  'conversations',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id').notNull(),
    kind: text('kind').notNull(), // 'team' | 'private'
    agentId: text('agent_id').$type<AgentId>(), // 仅 private
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({ projIdx: index('conversations_project_idx').on(t.projectId) }),
);

export const chatMessages = pgTable(
  'chat_messages',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id').notNull(),
    conversationId: text('conversation_id').notNull().default(''),
    runId: text('run_id'),
    authorType: text('author_type').notNull(),
    agentId: text('agent_id').$type<AgentId>(),
    mentions: jsonb('mentions').$type<AgentId[] | null>(),
    content: text('content').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    projIdx: index('chat_project_idx').on(t.projectId),
    convIdx: index('chat_conversation_idx').on(t.conversationId),
  }),
);

export const eventLog = pgTable(
  'event_log',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id').notNull(),
    seq: bigint('seq', { mode: 'number' }).notNull(),
    type: text('type').notNull(),
    payload: jsonb('payload').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({ projSeqIdx: index('event_log_proj_seq_idx').on(t.projectId, t.seq) }),
);

export const agentConfigs = pgTable('agent_configs', {
  id: text('id').primaryKey(),
  orgId: text('org_id').notNull(),
  agentId: text('agent_id'),
  provider: text('provider').notNull(),
  model: text('model').notNull(),
  settings: jsonb('settings').$type<Record<string, unknown>>().notNull().default({}),
});

export const usageRecords = pgTable('usage_records', {
  id: text('id').primaryKey(),
  orgId: text('org_id').notNull(),
  projectId: text('project_id'),
  tokens: integer('tokens').notNull().default(0),
  cost: numeric('cost').notNull().default('0'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/** 内测邀请码：一码一用。used_at 为空=未用；expires_at 为空=永不过期。 */
export const inviteCodes = pgTable('invite_codes', {
  code: text('code').primaryKey(),
  note: text('note').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  usedAt: timestamp('used_at', { withTimezone: true }),
  usedByUserId: text('used_by_user_id'),
});
