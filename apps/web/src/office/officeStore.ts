import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import type { AgentVisualStatus, AgentZone, VisualAgent, Vec2 } from './types';
import { allocatePosition, calculateMeetingSeatsSvg } from './position-allocator';
import { planWalkPath, calculateWalkDuration, interpolatePathPosition } from './movement-animator';
import { MEETING_TABLE_CENTER, ZONES } from './geometry';

/** 桥接层喂给办公室的单个 Agent 视图数据 */
export interface SyncItem {
  id: string;
  name: string;
  status: AgentVisualStatus;
  toolName?: string | null;
  bubbleText?: string | null;
  homeZone: AgentZone;
  /** 是否应在会议桌就座 */
  inMeeting: boolean;
}

interface OfficeState {
  agents: Record<string, VisualAgent>;
  selectedAgentId: string | null;
  links: { from: string; to: string }[];
  selectAgent: (id: string | null) => void;
  startMovement: (id: string, toZone: AgentZone, target: Vec2) => void;
  tickMovement: (id: string, deltaTime: number) => void;
  sync: (items: SyncItem[]) => void;
}

function occupiedSet(agents: Record<string, VisualAgent>): Set<string> {
  const s = new Set<string>();
  for (const a of Object.values(agents)) s.add(`${a.homePosition.x},${a.homePosition.y}`);
  return s;
}

/** 为某 home zone 分配落座坐标 */
function allocateHome(id: string, zone: AgentZone, agents: Record<string, VisualAgent>): Vec2 {
  if (zone === 'meeting') {
    // 会议室常驻（会管）：坐在会议桌一侧
    return { x: MEETING_TABLE_CENTER.x, y: MEETING_TABLE_CENTER.y + 70 };
  }
  if (zone === 'hotDesk') {
    return allocatePosition(id, true, occupiedSet(agents));
  }
  return allocatePosition(id, false, occupiedSet(agents));
}

export const useOfficeStore = create<OfficeState>()(
  immer((set) => ({
    agents: {},
    selectedAgentId: null,
    links: [],

    selectAgent: (id) =>
      set((s) => {
        s.selectedAgentId = s.selectedAgentId === id ? null : id;
      }),

    startMovement: (id, toZone, target) =>
      set((s) => {
        const a = s.agents[id];
        if (!a) return;
        const path = planWalkPath(a.position, target, a.zone, toZone);
        a.movement = {
          path,
          progress: 0,
          duration: calculateWalkDuration(path),
          startTime: Date.now(),
          fromZone: a.zone,
          toZone,
        };
      }),

    tickMovement: (id, deltaTime) =>
      set((s) => {
        const a = s.agents[id];
        if (!a?.movement) return;
        a.movement.progress = Math.min(a.movement.progress + deltaTime / a.movement.duration, 1);
        a.position = interpolatePathPosition(a.movement.path, a.movement.progress);
        if (a.movement.progress >= 1) {
          a.zone = a.movement.toZone;
          a.position = { ...a.movement.path[a.movement.path.length - 1] };
          a.movement = null;
        }
      }),

    sync: (items) =>
      set((s) => {
        // 会议座位分配
        const meetingIds = items.filter((i) => i.inMeeting).map((i) => i.id);
        const seats = calculateMeetingSeatsSvg(meetingIds.length, MEETING_TABLE_CENTER, 95);
        const seatById: Record<string, Vec2> = {};
        meetingIds.forEach((id, idx) => (seatById[id] = seats[idx]));

        for (const item of items) {
          let a = s.agents[item.id];
          if (!a) {
            const home = allocateHome(item.id, item.homeZone, s.agents);
            a = {
              id: item.id,
              name: item.name,
              status: item.status,
              position: { ...home },
              zone: item.homeZone,
              homePosition: { ...home },
              homeZone: item.homeZone,
              movement: null,
              speechBubble: null,
              currentTool: null,
              isSubAgent: false,
              isPlaceholder: false,
              confirmed: true,
            };
            s.agents[item.id] = a;
          }

          a.status = item.status;
          a.currentTool = item.toolName ? { name: item.toolName } : null;
          if (item.bubbleText) {
            a.speechBubble = { text: item.bubbleText, timestamp: Date.now() };
          } else if (item.status === 'idle') {
            a.speechBubble = null;
          }

          // 会议聚集 / 返回工位（仅在非移动中触发）
          if (!a.movement) {
            if (item.inMeeting && a.zone !== 'meeting') {
              const target = seatById[item.id] ?? MEETING_TABLE_CENTER;
              const path = planWalkPath(a.position, target, a.zone, 'meeting');
              a.movement = {
                path,
                progress: 0,
                duration: calculateWalkDuration(path),
                startTime: Date.now(),
                fromZone: a.zone,
                toZone: 'meeting',
              };
            } else if (!item.inMeeting && a.zone === 'meeting' && a.homeZone !== 'meeting') {
              const path = planWalkPath(a.position, a.homePosition, a.zone, a.homeZone);
              a.movement = {
                path,
                progress: 0,
                duration: calculateWalkDuration(path),
                startTime: Date.now(),
                fromZone: a.zone,
                toZone: a.homeZone,
              };
            }
          }
        }

        // 协作连线：会议中的成员互相连线
        s.links = [];
        for (let i = 0; i < meetingIds.length; i++) {
          for (let j = i + 1; j < meetingIds.length; j++) {
            s.links.push({ from: meetingIds[i], to: meetingIds[j] });
          }
        }
      }),
  })),
);

export { ZONES };
