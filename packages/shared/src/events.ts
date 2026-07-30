/**
 * WebSocket 事件协议（骨架版）。
 *
 * 这是「后端如何驱动前端」的契约：办公室角色动画、聊天流、产出物长出，
 * 全部由这一组事件驱动。MockClient 与未来的真后端都发这套事件。
 *
 * 注意：本协议会在「集成 OpenClaw Office 之后」根据其渲染层需要做一次回填修正。
 */

import type {
  AgentRuntimeStatus,
  Report,
  Blocker,
  Deliverable,
  RunNode,
  ChatMessage,
  ProjectOverview,
  OverviewModuleKey,
  OverviewStep,
  Source,
} from './domain';
import type { AgentId } from './agents';

// ---- 下行事件（服务端 → 前端） ----

export interface RunStartedEvent {
  type: 'run.started';
  projectId: string;
  runId: string;
  /** 本次 Run 计划执行的节点 */
  nodes: RunNode[];
  at: string;
}

export interface NodeStartedEvent {
  type: 'node.started';
  projectId: string;
  runId: string;
  nodeId: string;
  agentIds: AgentId[];
  at: string;
}

export interface NodeCompletedEvent {
  type: 'node.completed';
  projectId: string;
  runId: string;
  nodeId: string;
  at: string;
}

/** Agent 运行态变化（驱动办公室角色动画/状态点） */
export interface AgentStatusEvent {
  type: 'agent.status';
  projectId: string;
  agentId: AgentId;
  status: AgentRuntimeStatus;
  /** 顶部气泡/最新一句 */
  latestOutput?: string;
  progress?: number;
  /** 该状态所属会话；private 表示来自私聊，不应驱动团队办公室/卡片 */
  conversationId?: string;
  at: string;
}

/** Agent 流式输出一个文本增量（驱动聊天流逐字 + 报告流式追加） */
export interface AgentTokenEvent {
  type: 'agent.token';
  projectId: string;
  agentId: AgentId;
  /** 该 token 归属的消息 id（聊天）或报告 id */
  targetId: string;
  /** 归属：chat 消息 还是 report 正文 */
  target: 'chat' | 'report';
  /** 当 target==='chat' 时，该消息所属会话 id（前端据此分流到团队/私聊） */
  conversationId?: string;
  delta: string;
  at: string;
}

/** Agent 产出一个结构化结果（报告定稿/评分/雷达） */
export interface AgentOutputEvent {
  type: 'agent.output';
  projectId: string;
  agentId: AgentId;
  report: Report;
  at: string;
}

/** Agent 间会议发言（驱动会议室可视化 + 聊天流） */
export interface MeetingMessageEvent {
  type: 'meeting.message';
  projectId: string;
  message: ChatMessage;
  at: string;
}

/** 新增一条聊天消息（用户/Agent/系统） */
export interface ChatMessageEvent {
  type: 'chat.message';
  projectId: string;
  message: ChatMessage;
  at: string;
}

/** 抛出一个阻塞，需用户介入 */
export interface BlockerRaisedEvent {
  type: 'blocker.raised';
  projectId: string;
  blocker: Blocker;
  at: string;
}

export interface BlockerResolvedEvent {
  type: 'blocker.resolved';
  projectId: string;
  blockerId: string;
  at: string;
}

/** 产出物（Word/PPT 等成品文件）状态更新 */
export interface DeliverableUpdatedEvent {
  type: 'deliverable.updated';
  projectId: string;
  deliverable: Deliverable;
  at: string;
}

export interface RunCompletedEvent {
  type: 'run.completed';
  projectId: string;
  runId: string;
  at: string;
}

/**
 * 运行终止（失败/超时/被停止）——稳定性方案 L0.1 的「终态必达」信号。
 * 前端收到即清掉一切"运行中"指示（run/research/dd/autoPipeline），重新放开重试与推进入口，
 * 从而把"永久假卡"降级为"这步结束了，可重试"。
 */
export interface RunFailedEvent {
  type: 'run.failed';
  projectId: string;
  /** WorkflowRunner run 才有；背景调查/计划卡等直调路径可能无 runId */
  runId?: string;
  /** 运行类型（阶段 id / 'full_pipeline' / 'background_check' 等），供旁白与日志 */
  kind: string;
  reason: 'timeout' | 'stopped' | 'error';
  message?: string;
  at: string;
}

export interface ErrorEvent {
  type: 'error';
  projectId: string;
  message: string;
  at: string;
}

/** 项目总览更新（背景调查完成 / 单模块重跑或更新后）→ 前端刷新 */
export interface OverviewUpdatedEvent {
  type: 'overview.updated';
  projectId: string;
  /** 'all'=整体；或某个模块 key */
  scope: 'all' | OverviewModuleKey;
  status: ProjectOverview['status'];
  at: string;
}

/** 背景调查实时动作（驱动进度条/动作流/每卡状态）。moduleKey='anchors' 表示锚点阶段。 */
export interface OverviewProgressEvent {
  type: 'overview.progress';
  projectId: string;
  moduleKey: OverviewModuleKey | 'anchors';
  step: OverviewStep;
  at: string;
}

/** 资料解析状态更新（异步解析：上传后后台解析完成/失败）→ 前端刷新该资料状态 */
export interface SourceUpdatedEvent {
  type: 'source.updated';
  projectId: string;
  source: Source;
  at: string;
}

/** 固定流程游标变更（用户「进入下一步」/「回到此阶段」后）→ 前端刷新项目元数据 */
export interface StageChangedEvent {
  type: 'stage.changed';
  projectId: string;
  currentStage: string;
  at: string;
}

/** Deep research：研究计划就绪 → 推计划卡给用户确认/修改 */
export interface ResearchPlanEvent {
  type: 'research.plan';
  projectId: string;
  agentId: AgentId;
  title: string;
  /** 研究计划（计划卡数据）：步骤 + 来源范围 */
  plan: { title: string; steps: { id: number; question: string; why?: string }[]; sources: string[] };
  /** 所属会话：null/团队=团队群聊；private=某专家私聊。前端据此把计划卡归到对应 Tab */
  conversationId?: string;
  at: string;
}

/** Deep research：执行期实时动作（驱动进度流，复用 overview.progress 风格） */
export interface ResearchProgressEvent {
  type: 'research.progress';
  projectId: string;
  agentId: AgentId;
  step: OverviewStep;
  /** 所属会话（同 research.plan） */
  conversationId?: string;
  at: string;
}

/** Deep research：一个思考块就绪（Gemini 式：标题+叙事+来源胶囊） */
export interface ResearchThinkingEvent {
  type: 'research.thinking';
  projectId: string;
  agentId: AgentId;
  block: import('./domain').ResearchThinkingBlock;
  /** 所属会话（同 research.plan） */
  conversationId?: string;
  at: string;
}

/** 一份研究计划（计划卡数据），dd.plan 每个 Tab 一份、单阶段 research.plan 复用同结构 */
export interface ResearchPlanData {
  title: string;
  steps: { id: number; dimension?: string; question?: string; why?: string }[];
  sources: string[];
}

/** 尽调合并阶段：5 位专家的研究计划一次性就绪 → 推一张「5 Tab 计划卡」等用户确认 */
export interface DueDiligencePlanEvent {
  type: 'dd.plan';
  projectId: string;
  title: string;
  /** 5 个 Tab，每个 = 一位专家 + 其研究计划 */
  plans: { agentId: AgentId; title: string; plan: ResearchPlanData }[];
  at: string;
}

/** 一键全流程：自动驾驶状态（驱动前端全局「自动推进中」态 + 禁用单阶段操作） */
export interface PipelineAutoEvent {
  type: 'pipeline.auto';
  projectId: string;
  status: 'started' | 'stage' | 'done' | 'stopped' | 'error';
  /** status==='stage' 时：当前进入的阶段 id */
  stage?: string;
  at: string;
}

/** 项目笔记变动（起草/AI 建议/接受/编辑）→ 前端刷新笔记 + 红点 */
export interface NotesUpdatedEvent {
  type: 'notes.updated';
  projectId: string;
  notes: import('./domain').ProjectNotes;
  at: string;
}

/** 所有下行事件的联合类型 */
export type AgentEvent =
  | RunStartedEvent
  | NodeStartedEvent
  | NodeCompletedEvent
  | AgentStatusEvent
  | AgentTokenEvent
  | AgentOutputEvent
  | MeetingMessageEvent
  | ChatMessageEvent
  | BlockerRaisedEvent
  | BlockerResolvedEvent
  | DeliverableUpdatedEvent
  | RunCompletedEvent
  | RunFailedEvent
  | OverviewUpdatedEvent
  | OverviewProgressEvent
  | SourceUpdatedEvent
  | StageChangedEvent
  | ResearchPlanEvent
  | ResearchProgressEvent
  | ResearchThinkingEvent
  | DueDiligencePlanEvent
  | PipelineAutoEvent
  | NotesUpdatedEvent
  | ErrorEvent;

export type AgentEventType = AgentEvent['type'];

/** 事件订阅回调 */
export type EventHandler = (event: AgentEvent) => void;
export type Unsubscribe = () => void;

// ---- 上行指令（前端 → 服务端） ----

/** 用户介入指令的类型 */
export type InterventionKind =
  | 'resolve_blocker'
  | 'pause'
  | 'resume'
  | 'terminate'
  | 'rerun_node';

export interface Intervention {
  kind: InterventionKind;
  projectId: string;
  payload?: Record<string, unknown>;
}
