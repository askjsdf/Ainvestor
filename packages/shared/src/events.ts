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

export interface ErrorEvent {
  type: 'error';
  projectId: string;
  message: string;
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
