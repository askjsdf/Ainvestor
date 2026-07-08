/**
 * AInvestorClient — 前端与后端之间的唯一接口。
 *
 * 当前由 RealClient 实现（REST + WebSocket）。
 * 组件只依赖这个契约，不直接散落请求地址。
 */

import type {
  User,
  Project,
  Source,
  Report,
  Deliverable,
  Blocker,
  Run,
  ChatMessage,
  Conversation,
  ProjectNotes,
  NoteItem,
  AgentId,
  EventHandler,
  Unsubscribe,
  Intervention,
} from '@ainvestor/shared';

export interface LoginInput {
  email: string;
  password: string;
}

export interface RegisterInput {
  name: string;
  email: string;
  password: string;
  inviteCode: string;
}

export interface CreateProjectInput {
  name: string;
  industry: string;
  financingRound: string;
  description?: string;
}

export type LlmMode = 'local' | 'cloud';

export interface CreditLedgerItem {
  id: string;
  delta: number;
  reason: string;
  balanceAfter: number;
  createdAt: string;
}
export interface CreditsData {
  balance: number;
  ledger: CreditLedgerItem[];
}

/** 全局知识库（静态展示）一篇笔记 */
export interface KbNote {
  id: string;
  category: string;
  categoryLabel: string;
  title: string;
  agentId?: string;
  tags: string[];
  body: string;
}
export interface KbLink {
  source: string;
  target: string;
}
export interface KbData {
  categories: { key: string; label: string; count: number }[];
  notes: KbNote[];
  links: KbLink[];
}

/** 聊天中引用的文件（上传资料 + AI 报告），其内容会被带入 agent 上下文 */
export interface MessageRefs {
  sources?: string[];
  reports?: string[];
}

/** Deep research 计划（计划卡确认时回传后端） */
export interface ResearchPlanInput {
  title?: string;
  steps: { id?: number; dimension?: string; question: string; why?: string }[];
  sources?: string[];
}

export interface ModelConfig {
  provider: string;
  model: string;
  mode: LlmMode;
  apiKey: string;
  baseUrl: string;
  baseURL?: string;
}

export interface UpdateModelInput {
  provider: string;
  model: string;
  mode: LlmMode;
  apiKey: string;
  baseUrl: string;
  baseURL?: string;
}

export interface AInvestorClient {
  // ---- 鉴权 ----
  login(input: LoginInput): Promise<User>;
  register(input: RegisterInput): Promise<User>;
  logout(): Promise<void>;
  getCurrentUser(): User | null;

  // ---- 项目 ----
  listProjects(): Promise<Project[]>;
  getProject(id: string): Promise<Project | null>;
  createProject(input: CreateProjectInput): Promise<Project>;
  renameProject(id: string, name: string): Promise<Project>;
  deleteProject(id: string): Promise<void>;
  /** 取资料详情（含解析文本，用于预览） */
  getSourceDetail(projectId: string, sourceId: string): Promise<{ id: string; name: string; kind: string; parseStatus?: string; text: string }>;

  // ---- 资料（左栏） ----
  listSources(projectId: string): Promise<Source[]>;
  /** 上传资料文件（真实文件，后端解析为文本供 Agent 使用） */
  uploadSource(projectId: string, file: File): Promise<Source>;
  /** 删除单份资料（删库 + 删存储文件） */
  deleteSource(projectId: string, sourceId: string): Promise<void>;
  /** 下载用户上传的原始文件 */
  downloadSource(projectId: string, sourceId: string, filename: string): Promise<void>;
  /** 取原始文件的本地 blob URL（带鉴权拉取后生成，用于浏览器内原生预览）；用完需 revoke */
  getSourceFileUrl(projectId: string, sourceId: string): Promise<{ url: string; contentType: string } | null>;

  // ---- 一次分析的运行态 ----
  getRun(projectId: string): Promise<Run | null>;
  listReports(projectId: string): Promise<Report[]>;
  /** 取某逻辑文档(lineage)的全部版本（正序） */
  listDocumentVersions(projectId: string, lineageId: string): Promise<Report[]>;
  listDeliverables(projectId: string): Promise<Deliverable[]>;
  /** 下载交付物（触发浏览器下载） */
  downloadDeliverable(projectId: string, deliverableId: string, filename: string): Promise<void>;
  /** 导出单份报告为 Word（旧接口，保留兼容） */
  exportReport(projectId: string, reportId: string, filename: string): Promise<void>;
  /** 统一导出：单篇文档 → word/pdf/ppt */
  exportDocument(projectId: string, docId: string, format: 'word' | 'pdf' | 'ppt'): Promise<void>;
  /** 统一导出：整套（背景调查 + 全部最新文档） → word/pdf/ppt */
  exportBundle(projectId: string, format: 'word' | 'pdf' | 'ppt'): Promise<void>;
  /** 导出背景调查（项目总览） → word/pdf/ppt */
  exportOverview(projectId: string, format: 'word' | 'pdf' | 'ppt'): Promise<void>;
  listBlockers(projectId: string): Promise<Blocker[]>;
  listChat(projectId: string): Promise<ChatMessage[]>;

  // ---- 发起分析 ----
  /** 点右侧固定流程按钮（含「背景调查」workflowId='background_check'） */
  startWorkflow(projectId: string, workflowId: string): Promise<void>;
  /** 项目总览：单模块重试/更新 */
  retryOverviewModule(projectId: string, moduleKey: string): Promise<void>;
  /** 固定流程：进入下一步（游标前进，需当前阶段已有产物） */
  advanceStage(projectId: string): Promise<void>;
  /** 固定流程：回到某更早阶段（游标后退，后续阶段重新锁定） */
  gotoStage(projectId: string, target: string): Promise<void>;
  /** Deep research：计划卡「开始研究」——按确认的计划执行（专家/上下文由服务端 pending 提供） */
  confirmResearch(projectId: string, plan: ResearchPlanInput): Promise<void>;
  /** Deep research：计划卡「重新规划」——带用户调整意见重出计划 */
  replanResearch(projectId: string, note?: string): Promise<void>;
  /** 深度尽调「5 Tab 计划卡」：确认 5 份计划 → 顺序执行 */
  confirmDueDiligence(projectId: string, plans: { agentId: AgentId; plan: ResearchPlanInput }[]): Promise<void>;
  /** 深度尽调「5 Tab 计划卡」：带调整意见重新规划 */
  replanDueDiligence(projectId: string, note?: string): Promise<void>;
  /** 深度尽调：单独重做某一位专家（走单阶段计划卡，续版本） */
  redoDueDiligenceExpert(projectId: string, agentId: AgentId): Promise<void>;
  /** 一键全流程：从当前阶段起自动跑到最后 */
  startFullPipeline(projectId: string): Promise<void>;
  /** 一键全流程：停止（当前阶段跑完后停下） */
  stopFullPipeline(projectId: string): Promise<void>;
  /** 团队群聊发言：无 @ 默认给总监；@ 专家则该专家在群里直接答（mentions=被 @ 的专家） */
  sendTeamMessage(projectId: string, text: string, mentions?: AgentId[], refs?: MessageRefs): Promise<void>;
  /** 私聊某专家（独立上下文、多轮记忆） */
  sendPrivateMessage(projectId: string, agentId: AgentId, text: string, refs?: MessageRefs): Promise<void>;
  /** 自定义群聊：列出本项目的用户自建对话 */
  listConversations(projectId: string): Promise<Conversation[]>;
  /** 自定义群聊：新建（拉若干专家开新对话），返回会话 */
  createConversation(projectId: string, title: string, members: AgentId[]): Promise<Conversation>;
  /** 自定义群聊：发言（无 @ → 全体成员依次答；@ → 仅被 @ 的成员） */
  sendConversationMessage(projectId: string, conversationId: string, text: string, mentions?: AgentId[], refs?: MessageRefs): Promise<void>;
  /** 自定义群聊：删除（连同消息） */
  deleteConversation(projectId: string, conversationId: string): Promise<void>;

  // ---- 项目笔记（Memory） ----
  /** 读笔记（已接受正文 + 待确认建议 + 红点） */
  getNotes(projectId: string): Promise<ProjectNotes>;
  /** 用户替换正文（增删改/排序/切换不纳入打分） */
  saveNotes(projectId: string, items: NoteItem[]): Promise<ProjectNotes>;
  /** 追加一条正文（报告划词加入 / 手动新增） */
  addNoteItem(projectId: string, text: string, source?: NoteItem['source']): Promise<ProjectNotes>;
  /** 接受一条 AI 建议（可带修改文本）→ 进正文 */
  acceptNotePending(projectId: string, itemId: string, text?: string): Promise<ProjectNotes>;
  /** 拒绝一条 AI 建议 */
  rejectNotePending(projectId: string, itemId: string): Promise<ProjectNotes>;
  /** 清红点（用户已查看笔记） */
  markNotesSeen(projectId: string): Promise<void>;
  /** 用户介入（解决阻塞/暂停/终止/重跑） */
  intervene(intervention: Intervention): Promise<void>;

  // ---- 设置 ----
  /** 读个人资料（含机构名，供设置页回填） */
  getProfile(): Promise<{ name: string; email: string; role: string; avatar: string; orgName: string }>;
  /** 更新个人资料（名称 / 机构名 / 头像 dataURL） */
  updateProfile(input: { name: string; orgName?: string; avatar?: string }): Promise<User>;
  /** 修改密码 */
  changePassword(oldPassword: string, newPassword: string): Promise<void>;
  /** 积分：余额 + 流水明细 */
  getCredits(): Promise<CreditsData>;
  /** 投资偏好（账号级 markdown）：读（未设置返回默认模板） */
  getInvestmentPrefs(): Promise<string>;
  /** 投资偏好：保存 */
  updateInvestmentPrefs(markdown: string): Promise<string>;
  /** 赛道记忆：读（新建项目输入过的赛道） */
  getSectors(): Promise<string[]>;
  /** 赛道记忆：覆盖保存（设置页管理） */
  updateSectors(sectors: string[]): Promise<string[]>;
  getModelConfig(): Promise<ModelConfig>;
  updateModelConfig(input: UpdateModelInput): Promise<void>;

  // ---- 全局知识库（静态展示） ----
  getKnowledgeBase(): Promise<KbData>;

  // ---- 前端行为埋点上报（批量，fire-and-forget） ----
  sendAnalytics(events: { event: string; projectId?: string; sessionId?: string; props?: Record<string, unknown> }[]): Promise<void>;

  // ---- 实时事件订阅（WS 抽象） ----
  subscribe(projectId: string, handler: EventHandler): Unsubscribe;
}
