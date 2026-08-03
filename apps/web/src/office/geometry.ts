/** 办公室几何与常量（移植自 OpenClaw constants.ts，去掉 i18n 依赖） */
import type { AgentVisualStatus } from './types';

export const SVG_WIDTH = 1200;
export const SVG_HEIGHT = 700;

export const OFFICE = {
  x: 30,
  y: 20,
  width: SVG_WIDTH - 60,
  height: SVG_HEIGHT - 40,
  wallThickness: 6,
  cornerRadius: 18,
  corridorWidth: 28,
} as const;

const halfW = (OFFICE.width - OFFICE.corridorWidth) / 2;
const halfH = (OFFICE.height - OFFICE.corridorWidth) / 2;
const rightX = OFFICE.x + halfW + OFFICE.corridorWidth;
const bottomY = OFFICE.y + halfH + OFFICE.corridorWidth;

export const ZONES = {
  desk: { x: OFFICE.x, y: OFFICE.y, width: halfW, height: halfH, label: '尽调工位区' },
  meeting: { x: rightX, y: OFFICE.y, width: halfW, height: halfH, label: '会议室 · 投委会' },
  hotDesk: { x: OFFICE.x, y: bottomY, width: halfW, height: halfH, label: '决策区' },
  lounge: { x: rightX, y: bottomY, width: halfW, height: halfH, label: '休息区' },
} as const;

export const CORRIDOR_ENTRANCE = {
  x: ZONES.lounge.x + ZONES.lounge.width / 2,
  y: OFFICE.y + OFFICE.height - 30,
} as const;

export const CORRIDOR_CENTER = {
  x: OFFICE.x + OFFICE.width / 2,
  y: OFFICE.y + OFFICE.height / 2,
} as const;

export const ZONE_COLORS = {
  desk: '#f6f6f7',
  meeting: '#f1f1f2',
  hotDesk: '#f4f4f5',
  lounge: '#f7f7f8',
  corridor: '#ededee',
  wall: '#d4d4d8',
} as const;

/** 视觉状态颜色（iOS26 灰阶，金色仅保留给 logo） */
export const STATUS_COLORS: Record<AgentVisualStatus, string> = {
  idle: '#94a3b8',
  thinking: '#050505',
  tool_calling: '#27272a',
  speaking: '#18181b',
  spawning: '#27272a',
  error: '#ef4444',
  offline: '#cbd5e1',
};

/** 视觉状态标签：值为 i18n key（`status.*`），由组件用 t(STATUS_LABELS[status]) 渲染 */
export const STATUS_LABELS: Record<AgentVisualStatus, string> = {
  idle: 'status.idle',
  thinking: 'status.thinking',
  tool_calling: 'status.tool_calling',
  speaking: 'status.speaking',
  spawning: 'status.spawning',
  error: 'status.blocked',
  offline: 'status.offline',
};

export const DESK_GRID_COLS = 4;
export const DESK_GRID_ROWS = 3;
export const DESK_MAX_AGENTS = DESK_GRID_COLS * DESK_GRID_ROWS;

export const HOT_DESK_GRID_COLS = 4;
export const HOT_DESK_GRID_ROWS = 3;

export const MIN_DESK_WIDTH = 100;

export const FURNITURE = {
  desk: { width: 100, height: 60 },
  chair: { size: 30 },
  meetingTable: { minRadius: 60, maxRadius: 100 },
  sofa: { width: 110, height: 50 },
  plant: { width: 28, height: 36 },
  coffeeCup: { size: 14 },
} as const;

export const DESK_UNIT = {
  width: 140,
  height: 110,
  avatarRadius: 34,
  avatarOffsetY: -8,
} as const;

export const AVATAR = {
  radius: 34,
  selectedRadius: 40,
  strokeWidth: 1.5,
  nameLabelMaxChars: 12,
} as const;

export const SCALE_X_2D_TO_3D = 16 / SVG_WIDTH;
export const SCALE_Z_2D_TO_3D = 12 / SVG_HEIGHT;
export const MEETING_SEAT_RADIUS = 1.7;

/** 会议桌中心（会议区几何中心） */
export const MEETING_TABLE_CENTER = {
  x: ZONES.meeting.x + ZONES.meeting.width / 2,
  y: ZONES.meeting.y + ZONES.meeting.height / 2,
} as const;
