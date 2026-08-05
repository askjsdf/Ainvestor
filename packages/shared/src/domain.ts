/**
 * 领域模型 — 前后端共享的单一事实来源。
 * 这里定义的类型既被前端组件消费，也将被后端编排器/持久化层复用。
 */

import type { AgentId } from './agents';

// ============== 用户与机构 ==============

// 已知系统角色 + 允许用户自定义职务文本（(string & {}) 保留已知值的自动补全）
export type UserRole = 'im' | 'partner' | 'admin' | 'founder' | (string & {});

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
  /** 项目总览（背景调查产物，事实层） */
  overview?: ProjectOverview;
  /** 固定流程当前所在阶段（状态机游标，见 workflows.ts PIPELINE_STAGE_IDS）。缺省=background_check */
  currentStage?: string;
}

// ============== 项目总览 / 背景调查（事实层） ==============

/** 总览的 10 个固定模块 */
export type OverviewModuleKey =
  | 'positioning'
  | 'team'
  | 'product'
  | 'market'
  | 'competition'
  | 'businessModel'
  | 'traction'
  | 'financials'
  | 'funding'
  | 'risk';

/** 字段对账状态：印证/矛盾/缺口/仅BP/外部补充 */
export type OverviewFieldStatus = 'verify' | 'conflict' | 'gap' | 'bp' | 'ext';

/** BP 线（带页码/附件标记） */
export interface OverviewBPSource {
  value: string;
  page?: number;
  annex?: boolean;
}
/** 外部线（真实链接 或 文字说明） */
export interface OverviewExtSource {
  value: string;
  url?: string;
  label?: string;
  note?: string;
}

/** 字段级可视化结构化数据（前端纯展示，缺则回退文字） */
export type OverviewViz =
  | { type: 'stepper'; steps: string[]; cur: number }
  | { type: 'ip'; total: number; items: { label: string; v: number; hot?: boolean }[] }
  | { type: 'donut'; hole?: string; items: { label: string; v: number }[] }
  | { type: 'finance'; years: { y: string; rev: number; margin?: number }[] }
  | { type: 'timeline'; events: { y: string; t: string }[] }
  | { type: 'table'; cols: string[]; rows: string[][] }
  | { type: 'members'; list: { name: string; role: string }[] }
  | { type: 'tags'; items: string[] };

/** 一个字段：BP 线 + 外部线 + 对账状态 + 可选可视化 */
export interface OverviewField {
  bp?: OverviewBPSource;
  ext?: OverviewExtSource;
  status: OverviewFieldStatus;
  viz?: OverviewViz;
}

/** AI 调研过程中的一条动作（持久化，供"AI过程"查看 + 实时流） */
export interface OverviewStep {
  kind: 'info' | 'search' | 'synth' | 'conflict' | 'done' | 'error';
  text: string;
  at: string;
}

/** 一个模块块（支持单模块重跑/版本） */
export interface OverviewModule {
  key: OverviewModuleKey;
  status: 'ready' | 'running' | 'error';
  version: number;
  updatedAt: string;
  error?: string;
  /** 字段 id → 值 */
  fields: Record<string, OverviewField>;
  /** 模块级"外部行业背景"（品类/行业/可比情报，非逐字段核验）。text 内含 [n] 引用标记 */
  background?: { text: string };
  /** 参考来源（编号引用体系）：正文 ext/background 里的 [n] 指向此表 n */
  references?: { n: number; title: string; url: string; site?: string }[];
  /** AI 调研动作日志（提取/搜索/对账/矛盾/完成），供调试 */
  trace?: OverviewStep[];
}

/** Bootstrap 抽出的搜索锚点 */
export interface OverviewAnchors {
  companyName: string;
  founders: string[];
  products: string[];
  /** 产品品类/赛道细分（搜索主力锚点，如"安保巡逻机器人"） */
  category: string;
  sector: string;
  knownCompetitors: string[];
}

export interface ProjectOverview {
  status: 'idle' | 'running' | 'partial' | 'ready' | 'error';
  anchors?: OverviewAnchors;
  /** 档案完整度 0-100（代码算） */
  completeness: number;
  updatedAt: string;
  modules: Partial<Record<OverviewModuleKey, OverviewModule>>;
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
  /** Deep research 引用来源（正文 [n] 指向此表）。由研究引擎产出 */
  references?: { n: number; title: string; url: string; site?: string }[];
  /** Deep research 内部依据（被引用的上传材料：来源文件标签 + 页码 + 摘要），供「内部资料」tab 展示。
   * source=文件引用标签（多文件精确溯源）；page=文件内页码（0/缺省=无页码，如 Excel/docx）。 */
  internalRefs?: { source?: string; page: number; excerpt: string }[];
  /** Deep research 思考过程（Gemini 式叙事块），留存供回看 */
  trace?: ResearchThinkingBlock[];
  createdAt: string;
  updatedAt: string;
}

/** Deep research 的一个「思考块」：标题 + 叙事 + 本块查阅的来源（Gemini 式） */
export interface ResearchThinkingBlock {
  title: string;
  text: string;
  sources: { title: string; url: string; site?: string }[];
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

export type ConversationKind = 'team' | 'private' | 'custom';

export interface Conversation {
  id: string;
  projectId: string;
  kind: ConversationKind;
  /** 仅 private：对应的专家 */
  agentId?: AgentId;
  /** 仅 custom：会话标题（用户自定义群聊） */
  title?: string;
  /** 仅 custom：参与的专家成员 */
  members?: AgentId[];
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

/** 自定义群聊会话 id（每项目内唯一，customId 为随机短 id）。成员/标题存库，不由 id 反解。 */
export function customConversationId(projectId: string, customId: string): string {
  return `custom_${projectId}__${customId}`;
}

/** 解析会话 id → 域类型与（私聊的）专家 id / （自定义的）customId */
export function parseConversationId(
  projectId: string,
  conversationId: string,
): { kind: ConversationKind; agentId?: AgentId; customId?: string } {
  if (conversationId === teamConversationId(projectId)) return { kind: 'team' };
  const privPrefix = `priv_${projectId}__`;
  if (conversationId.startsWith(privPrefix)) {
    return { kind: 'private', agentId: conversationId.slice(privPrefix.length) as AgentId };
  }
  const customPrefix = `custom_${projectId}__`;
  if (conversationId.startsWith(customPrefix)) {
    return { kind: 'custom', customId: conversationId.slice(customPrefix.length) };
  }
  // 兜底：未知归团队
  return { kind: 'team' };
}

// ============== 项目笔记（Memory：用户确认的事实与打分口径） ==============

/** 笔记条目来源：背景调查起草 / 用户手填 / AI 建议 / 报告划词 */
export type NoteSource = 'overview' | 'user' | 'ai' | 'highlight';

/** 一条笔记要点（bullet） */
export interface NoteItem {
  id: string;
  text: string;
  /** 展示分组：已知 / 待补充 / 冲突 / 洞察（可空） */
  category?: string;
  /** 标记为「不纳入打分」：注入时提示专家按 N/A 处理、不因缺失扣分 */
  excludeFromScoring?: boolean;
  source: NoteSource;
  createdAt: string;
}

/** 一个项目的笔记态：已接受正文 + 待确认建议 + 未读红点 */
export interface ProjectNotes {
  /** 已接受的正文条目（唯一喂给分析的部分） */
  items: NoteItem[];
  /** AI 提出、待用户 ✓ 的建议（不进分析，直到被接受） */
  pending: NoteItem[];
  /** 有新变动未读 → 前端「笔记」Tab 亮红点 */
  unseen: boolean;
}

/**
 * 把已接受的笔记条目渲染成注入专家上下文的文本块（纯函数，供 server 注入用）。
 * 空则返回空串；含「不纳入打分」时附打分口径说明。
 */
export function renderNotesForContext(items: NoteItem[]): string {
  if (!items?.length) return '';
  const hasExcluded = items.some((i) => i.excludeFromScoring);
  const head = [
    '# 项目笔记（用户已确认的事实与口径，优先级高于其它推断）',
    hasExcluded
      ? '说明：标注【不纳入打分】的条目为用户确认「暂不可得」的信息，评估时按 N/A 处理，不要因其缺失而降低相应维度评分。'
      : '',
  ].filter(Boolean);
  const lines = items.map((i) => `- ${i.text}${i.excludeFromScoring ? ' 【不纳入打分】' : ''}`);
  return [...head, ...lines].join('\n');
}
