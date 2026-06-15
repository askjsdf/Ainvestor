/** 办公室可视化的本地类型（移植自 OpenClaw，去掉 Gateway 依赖） */

export type AgentZone = 'desk' | 'meeting' | 'hotDesk' | 'lounge' | 'corridor';

export type AgentVisualStatus =
  | 'idle'
  | 'thinking'
  | 'tool_calling'
  | 'speaking'
  | 'spawning'
  | 'error'
  | 'offline';

export interface Vec2 {
  x: number;
  y: number;
}

export interface Movement {
  path: Vec2[];
  progress: number; // 0-1
  duration: number; // seconds
  startTime: number;
  fromZone: AgentZone;
  toZone: AgentZone;
}

export interface VisualAgent {
  id: string;
  name: string;
  status: AgentVisualStatus;
  position: Vec2;
  zone: AgentZone;
  homePosition: Vec2;
  homeZone: AgentZone;
  movement: Movement | null;
  speechBubble: { text: string; timestamp: number } | null;
  currentTool: { name: string } | null;
  isSubAgent: boolean;
  isPlaceholder: boolean;
  confirmed: boolean;
}
