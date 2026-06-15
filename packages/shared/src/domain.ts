/**
 * 领域模型 — 前后端共享的单一事实来源。
 * 这里定义的类型既被前端组件消费，也将被后端编排器/持久化层复用。
 */

import type { AgentId } from './agents';

// ============== 用户与机构 ==============

export type UserRole = 'im' | 'partner' | 'admin' | 'founder';

export interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  avatar: string;
  orgId: string;
}

export interface Organization {
  id: string;
  name: string;
  type: string;
}

// ============== 项目 ==============

/** 项目生命周期阶段（采纳原型里更完整的 6 段） */
export type ProjectStage =
  | 'bp' // 已上传 BP，待初筛
  | 'screening' // 初筛中/已初筛
  | 'interview' // 创始人访谈
  | 'due_diligence' // 深度尽调
  | 'decision' // 投资决策
  | 'archived'; // 归档

export type RiskLevel = 'low' | 'medium' | 'high';

/** 雷达图的一个维度点 */
export interface RadarPoint {
  subject: string;
  score: number; // 0-100
  fullMark: number;
}

export interface Project {
  id: string;
  orgId: string;
  name: string;
  logo?: string;
  industry: string;
  financingRound: string;
  stage: ProjectStage;
  riskLevel: RiskLevel;
  /** AI 综合信心分 0-100 */
  aiConfidence: number;
  description: string;
  /** AI 生成的项目档案卡（关键事实摘要） */
  factCard?: string;
  owner: string;
  updatedAt: string;
  radar: RadarPoint[];
  /** 资料数量 */
  sourceCount: number;
  /** 已分析进度 0-100 */
  analyzedPercent: number;
  /** 当前活跃的分析运行实例 id（一个项目可有多次 Run） */
  activeRunId?: string;
}

// ============== 资料（左栏 Sources） ==============

export type SourceKind = 'pdf' | 'doc' | 'ppt' | 'excel' | 'image' | 'audio' | 'report';

/** 解析状态：parsed=已抽取文本；failed=可解析格式但抽取失败；unsupported=格式不支持；pending=待处理 */
export type SourceParseStatus = 'parsed' | 'failed' | 'unsupported' | 'pending';

export interface Source {
  id: string;
  projectId: string;
  name: string;
  kind: SourceKind;
  size: string;
  uploadedAt: string;
  /** 解析状态（前端据此提示"未能解析"） */
  parseStatus?: SourceParseStatus;
  /** 若该资料是由某个 Agent 产出回流而来 */
  generatedByAgentId?: AgentId;
}

// ============== Run / 节点（一次分析的运行实例） ==============

export type RunStatus = 'idle' | 'running' | 'paused' | 'completed' | 'error';

/** 一个分析阶段节点（对应业务流程 DAG 的一个步骤） */
export type RunNodeStatus = 'pending' | 'running' | 'blocked' | 'completed' | 'skipped' | 'error';

export interface RunNode {
  id: string;
  /** 关联的工作流 id，如 'preliminary_screening' */
  workflowId: string;
  title: string;
  status: RunNodeStatus;
  /** 参与该节点的 Agent id 列表 */
  agentIds: AgentId[];
  progress: number; // 0-100
  startedAt?: string;
  completedAt?: string;
}

export interface Run {
  id: string;
  projectId: string;
  status: RunStatus;
  nodes: RunNode[];
  createdAt: string;
}

// ============== Agent 运行态 ==============

export type AgentRuntimeStatus =
  | 'idle' // 待命
  | 'thinking' // 思考中
  | 'analyzing' // 分析中
  | 'writing' // 撰写中
  | 'scanning' // 检索中
  | 'tool_calling' // 调用工具
  | 'speaking' // 发言中
  | 'meeting' // 开会中
  | 'blocked' // 受阻（等待用户）
  | 'done' // 完成
  | 'error';

export interface AgentRuntime {
  agentId: AgentId;
  status: AgentRuntimeStatus;
  /** 顶部气泡/最新一句输出 */
  latestOutput: string;
  progress: number; // 0-100
}

// ============== 报告（结构化产出） ==============

/** 评分表的一行 */
export interface ScoreRow {
  dimension: string;
  weight?: string;
  score: number;
  note?: string;
}

/** 产出物类型：专家报告 / AI 综合备忘录 / 演示文稿内容 */
export type DocumentKind = 'report' | 'memo' | 'deck';

/** deck（演示文稿）的结构化内容 */
export interface DeckSlide {
  title: string;
  bullets: string[];
  note?: string;
}
export interface DeckContent {
  slides: DeckSlide[];
}

/**
 * 产出物（Document）同时持有「结构化数据」与「渲染后的 markdown」。
 * 兼容历史：类型名保留 Report，新增 kind 区分 report/memo/deck；Document 为其别名。
 */
export interface Report {
  id: string;
  projectId: string;
  runId: string;
  /** 产出该文档的 Agent */
  agentId: AgentId;
  /** 产出物类型，默认 report */
  kind?: DocumentKind;
  /** deck 的结构化幻灯片内容（kind==='deck' 时） */
  content?: DeckContent;
  /** 版本归组：同一逻辑文档的多个版本共享 lineageId */
  lineageId?: string;
  /** 版本号，从 1 起 */
  version?: number;
  /** 是否该 lineage 的最新版本 */
  isLatest?: boolean;
  title: string;
  /** 报告正文（markdown，可能流式逐步追加） */
  markdown: string;
  /** 可选的结构化评分 */
  scores?: ScoreRow[];
  /** 可选的雷达图数据 */
  radar?: RadarPoint[];
  /** 总分 / 结论 */
  totalScore?: number;
  conclusion?: string;
  status: 'draft' | 'streaming' | 'ready' | 'error';
  /** 所属会话：null/团队=团队产出；private=某私聊私有产出 */
  conversationId?: string;
  createdAt: string;
  updatedAt: string;
}

/** Document 是 Report 的统一别名（产出物：report/memo/deck） */
export type Document = Report;

// ============== 交付物（右栏产出物 — 文档/PPT 等成品文件） ==============

export type DeliverableKind = 'word' | 'ppt' | 'excel' | 'pdf' | 'report';

export interface Deliverable {
  id: string;
  projectId: string;
  name: string;
  kind: DeliverableKind;
  status: 'generating' | 'ready';
  progress: number;
  updatedAt: string;
  /** 关联的报告 id（若该交付物由某报告导出） */
  reportId?: string;
  /** 所属会话：null/团队=团队产出；private=某私聊私有产出 */
  conversationId?: string;
}

// ============== 阻塞（HITL — 需要用户介入） ==============

export type BlockerKind = 'authorization' | 'confirmation' | 'input' | 'upload';

export interface Blocker {
  id: string;
  projectId: string;
  agentId: AgentId;
  kind: BlockerKind;
  description: string;
  priority: 'high' | 'medium';
  status: 'pending' | 'resolved';
  /** 推荐的一键动作文案 */
  recommendedAction?: string;
}

// ============== 聊天消息（中栏聊天态 / 命令栏） ==============

export type ChatAuthorType = 'user' | 'agent' | 'system';

export interface ChatMessage {
  id: string;
  projectId: string;
  /** 所属会话：团队群聊 或 某专家私聊。路由核心 */
  conversationId: string;
  authorType: ChatAuthorType;
  /** agent 消息=作者；user 消息=不再用作路由（路由靠 conversationId + mentions） */
  agentId?: AgentId;
  /** 团队群聊中用户 @ 提及的专家（user 消息用） */
  mentions?: AgentId[];
  content: string;
  /** 是否正在流式输出 */
  streaming?: boolean;
  createdAt: string;
}

// ============== 会话（团队群聊 / 专家私聊） ==============

export type ConversationKind = 'team' | 'private';

export interface Conversation {
  id: string;
  projectId: string;
  kind: ConversationKind;
  /** 仅 private：对应的专家 */
  agentId?: AgentId;
  createdAt: string;
}

/** 团队群聊会话 id（每项目唯一） */
export function teamConversationId(projectId: string): string {
  return `team_${projectId}`;
}

/** 专家私聊会话 id（每项目每专家唯一）。用 `__` 分隔，便于解析（agentId 内只含单下划线） */
export function privateConversationId(projectId: string, agentId: AgentId): string {
  return `priv_${projectId}__${agentId}`;
}

/** 解析会话 id → 域类型与（私聊的）专家 id */
export function parseConversationId(
  projectId: string,
  conversationId: string,
): { kind: ConversationKind; agentId?: AgentId } {
  if (conversationId === teamConversationId(projectId)) return { kind: 'team' };
  const privPrefix = `priv_${projectId}__`;
  if (conversationId.startsWith(privPrefix)) {
    return { kind: 'private', agentId: conversationId.slice(privPrefix.length) as AgentId };
  }
  // 兜底：未知归团队
  return { kind: 'team' };
}
