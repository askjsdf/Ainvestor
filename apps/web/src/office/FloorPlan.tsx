/** 等距办公室平面图（基于 OpenClaw 几何，自绘家具，接我们的 officeStore） */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { AGENTS, type AgentId } from '@ainvestor/shared';
import { useOfficeStore } from './officeStore';
import { AgentAvatar } from './AgentAvatar';
import { agentAvatar } from '@/lib/avatar';
import { AVATAR, SVG_WIDTH, SVG_HEIGHT, STATUS_LABELS, ZONES } from './geometry';
import type { Vec2, VisualAgent } from './types';
import { useT } from '@/i18n';

const PROFILE_CARD_WIDTH = 320;
const PROFILE_CARD_INITIAL_HEIGHT = 224;
const PROFILE_CARD_PADDING = 12;
const AVATAR_POSITION_STORAGE_KEY = 'ainvestor.office.avatarPositions.v1';
const AVATAR_DRAG_MARGIN = AVATAR.selectedRadius + 6;

interface ProfileState {
  agentId: string;
  x: number;
  y: number;
}

interface DragState {
  agentId: string;
  offsetX: number;
  offsetY: number;
  startClientX: number;
  startClientY: number;
  moved: boolean;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function clampAvatarPosition(point: Vec2): Vec2 {
  return {
    x: clamp(point.x, AVATAR_DRAG_MARGIN, SVG_WIDTH - AVATAR_DRAG_MARGIN),
    y: clamp(point.y, AVATAR_DRAG_MARGIN, SVG_HEIGHT - AVATAR_DRAG_MARGIN),
  };
}

function readManualPositions(): Record<string, Vec2> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(AVATAR_POSITION_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, Vec2>;
    return Object.fromEntries(
      Object.entries(parsed).filter(([, value]) => Number.isFinite(value?.x) && Number.isFinite(value?.y)),
    );
  } catch {
    return {};
  }
}

function hashString(seedText: string): number {
  let hash = 0;
  for (let i = 0; i < seedText.length; i++) {
    hash = (hash * 31 + seedText.charCodeAt(i)) >>> 0;
  }
  return hash;
}

function lcg(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x1_0000_0000;
  };
}

function buildZonePoints(
  zone: { x: number; y: number; width: number; height: number },
  count: number,
): Vec2[] {
  if (count <= 0) return [];
  const targetCount = count + 2;
  const cols = Math.max(2, Math.min(8, Math.ceil(Math.sqrt(targetCount) + 1)));
  const rows = Math.max(2, Math.ceil(targetCount / cols));
  const cellW = zone.width / (cols + 1);
  const cellH = zone.height / (rows + 1);

  const points: Vec2[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      points.push({
        x: Math.round(zone.x + cellW * (c + 1)),
        y: Math.round(zone.y + cellH * (r + 1)),
      });
    }
  }
  return points.slice(0, Math.max(1, Math.min(targetCount, points.length)));
}

function shufflePoints(points: Vec2[], seedText: string): Vec2[] {
  const next = lcg(hashString(seedText));
  const out = [...points];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    const t = out[i];
    out[i] = out[j];
    out[j] = t;
  }
  return out;
}

function withRegionPlacement(agents: VisualAgent[]): VisualAgent[] {
  const zoneMap: Record<string, VisualAgent[]> = {};
  for (const a of agents) {
    const zone = a.movement ? 'moving' : a.homeZone;
    if (!zoneMap[zone]) zoneMap[zone] = [];
    zoneMap[zone].push(a);
  }

  const placements = new Map<string, Vec2>();
  const zoneKeys = Object.keys(ZONES) as Array<keyof typeof ZONES>;

  for (const zoneKey of zoneKeys) {
    const list = zoneMap[zoneKey] ?? [];
    if (list.length === 0) continue;

    const points = shufflePoints(buildZonePoints(ZONES[zoneKey], list.length), `${zoneKey}`);
    const sorted = [...list].sort((x, y) => x.id.localeCompare(y.id));

    sorted.forEach((agent, index) => {
      const p = points[index % points.length];
      if (p) {
        placements.set(agent.id, p);
      }
    });
  }

  const moving = zoneMap.moving ?? [];
  for (const agent of moving) {
    if (agent.position) {
      placements.set(agent.id, agent.position);
    }
  }

  return agents.map((agent) => {
    const pos = placements.get(agent.id);
    if (!pos) return agent;
    return { ...agent, position: pos };
  });
}

interface FloorPlanProps {
  onOpenChat?: (agentId: AgentId) => void;
}

export function FloorPlan({ onOpenChat }: FloorPlanProps) {
  const t = useT();
  const byId = useOfficeStore((s) => s.agents);
  const baseAgents = useMemo(() => withRegionPlacement(Object.values(byId)), [byId]);
  const [manualPositions, setManualPositions] = useState<Record<string, Vec2>>(() => readManualPositions());
  const [profileAgent, setProfileAgent] = useState<ProfileState | null>(null);
  const [profileCardHeight, setProfileCardHeight] = useState(PROFILE_CARD_INITIAL_HEIGHT);
  const [draggingAgentId, setDraggingAgentId] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const profileCardRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const suppressClickAgentRef = useRef<string | null>(null);

  const agents = useMemo(
    () =>
      baseAgents.map((agent) => {
        const manual = manualPositions[agent.id];
        if (!manual || agent.movement) return agent;
        return { ...agent, position: manual };
      }),
    [baseAgents, manualPositions],
  );

  useEffect(() => {
    window.localStorage.setItem(AVATAR_POSITION_STORAGE_KEY, JSON.stringify(manualPositions));
  }, [manualPositions]);

  const toSvgPoint = useCallback((clientX: number, clientY: number): Vec2 | null => {
    const svg = svgRef.current;
    const matrix = svg?.getScreenCTM();
    if (!svg || !matrix) return null;
    const point = svg.createSVGPoint();
    point.x = clientX;
    point.y = clientY;
    const svgPoint = point.matrixTransform(matrix.inverse());
    return { x: svgPoint.x, y: svgPoint.y };
  }, []);

  const handleAvatarPointerDown = useCallback(
    (agent: VisualAgent, event: ReactPointerEvent<SVGGElement>) => {
      if (agent.movement) return;
      const point = toSvgPoint(event.clientX, event.clientY);
      if (!point) return;
      event.preventDefault();
      event.stopPropagation();
      dragRef.current = {
        agentId: agent.id,
        offsetX: agent.position.x - point.x,
        offsetY: agent.position.y - point.y,
        startClientX: event.clientX,
        startClientY: event.clientY,
        moved: false,
      };
      setProfileAgent(null);
      setDraggingAgentId(agent.id);
    },
    [toSvgPoint],
  );

  useEffect(() => {
    if (!draggingAgentId) return undefined;

    const handlePointerMove = (event: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      const point = toSvgPoint(event.clientX, event.clientY);
      if (!point) return;
      event.preventDefault();
      drag.moved =
        drag.moved || Math.hypot(event.clientX - drag.startClientX, event.clientY - drag.startClientY) > 4;

      const nextPosition = clampAvatarPosition({
        x: point.x + drag.offsetX,
        y: point.y + drag.offsetY,
      });
      setManualPositions((positions) => ({ ...positions, [drag.agentId]: nextPosition }));
    };

    const handlePointerUp = () => {
      const drag = dragRef.current;
      if (drag?.moved) suppressClickAgentRef.current = drag.agentId;
      dragRef.current = null;
      setDraggingAgentId(null);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp, { once: true });
    window.addEventListener('pointercancel', handlePointerUp, { once: true });

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [draggingAgentId, toSvgPoint]);

  const handleAvatarClick = useCallback((agent: VisualAgent) => {
    if (suppressClickAgentRef.current === agent.id) {
      suppressClickAgentRef.current = null;
      return false;
    }
    const x = Math.min(Math.max(agent.position.x + 20, 12), SVG_WIDTH - PROFILE_CARD_WIDTH - 12);
    const preferAbove = agent.position.y - PROFILE_CARD_INITIAL_HEIGHT - PROFILE_CARD_PADDING;
    const below = agent.position.y + 34;
    const rawY = preferAbove < PROFILE_CARD_PADDING ? below : preferAbove;
    const y = Math.min(Math.max(rawY, 12), SVG_HEIGHT - PROFILE_CARD_INITIAL_HEIGHT - 12);
    setProfileCardHeight(PROFILE_CARD_INITIAL_HEIGHT);
    setProfileAgent({ agentId: agent.id, x, y });
  }, []);

  const closeProfile = useCallback(() => {
    setProfileAgent(null);
  }, []);

  const openChat = useCallback(
    (agentId: string) => {
      onOpenChat?.(agentId as AgentId);
      setProfileAgent(null);
    },
    [onOpenChat],
  );

  const profile = profileAgent ? AGENTS[profileAgent.agentId as keyof typeof AGENTS] : null;
  const profileVisualAgent = profileAgent ? agents.find((agent) => agent.id === profileAgent.agentId) : null;
  const profileStatus = t(profileVisualAgent ? STATUS_LABELS[profileVisualAgent.status] : 'status.idle');
  const profileName = profile?.displayName ?? '';
  const profileAvatar = profile ? agentAvatar(profile.avatarSeed) : '';

  useLayoutEffect(() => {
    if (!profileAgent || !profile) return;
    const card = profileCardRef.current;
    const svg = svgRef.current;
    if (!card || !svg) return;

    const measure = () => {
      const svgRect = svg.getBoundingClientRect();
      const scaleY = svgRect.height / SVG_HEIGHT;
      if (!scaleY) return;

      const rectHeightInSvg = card.getBoundingClientRect().height / scaleY;
      const contentHeight = Math.max(rectHeightInSvg, card.scrollHeight);
      const nextHeight = Math.ceil(contentHeight) + 4;
      setProfileCardHeight((current) => (Math.abs(current - nextHeight) > 1 ? nextHeight : current));
      setProfileAgent((current) => {
        if (!current) return current;
        const nextY = Math.min(Math.max(current.y, 12), SVG_HEIGHT - nextHeight - 12);
        return Math.abs(nextY - current.y) > 1 ? { ...current, y: nextY } : current;
      });
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(card);
    return () => observer.disconnect();
  }, [profileAgent?.agentId, profile, profileName, profileStatus]);

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
      preserveAspectRatio="xMidYMid meet"
      width="100%"
      height="100%"
      onClick={closeProfile}
      style={{ userSelect: 'none' }}
    >
      {agents.map((a) => (
        <AgentAvatar
          key={a.id}
          agent={a}
          minimal
          isDragging={draggingAgentId === a.id}
          onAvatarClick={handleAvatarClick}
          onAvatarPointerDown={handleAvatarPointerDown}
        />
      ))}

      {profileAgent && profile && (
        <foreignObject
          x={profileAgent.x}
          y={profileAgent.y}
          width={PROFILE_CARD_WIDTH}
          height={profileCardHeight}
          onClick={(e) => e.stopPropagation()}
        >
          <div
            ref={profileCardRef}
            style={{
              width: PROFILE_CARD_WIDTH - 2,
              background: '#fff',
              borderRadius: 22,
              border: '1px solid rgba(0, 0, 0, 0.08)',
              boxShadow: '0 18px 42px rgba(15, 23, 42, 0.14)',
              padding: '16px',
              boxSizing: 'border-box',
              display: 'flex',
              flexDirection: 'column',
              color: '#0f172a',
              fontFamily:
                'SF Pro Text, -apple-system, BlinkMacSystemFont, PingFang SC, Hiragino Sans GB, Microsoft YaHei, Arial, sans-serif',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
              <span style={{ fontSize: 14, fontWeight: 800, color: '#334155' }}>{t('office.personProfile')}</span>
              <button
                type="button"
                onClick={closeProfile}
                style={{
                  border: 'none',
                  background: 'none',
                  cursor: 'pointer',
                  color: '#64748b',
                  fontSize: 22,
                  lineHeight: 1,
                  padding: 0,
                  margin: 0,
                  width: 24,
                  height: 24,
                }}
              >
                ×
              </button>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <img
                src={profileAvatar}
                alt={profileName}
                style={{
                  width: 64,
                  height: 64,
                  borderRadius: '50%',
                  border: '1px solid rgba(0,0,0,0.08)',
                  objectFit: 'cover',
                  background: '#fff',
                  flexShrink: 0,
                }}
              />
              <div style={{ minWidth: 0 }}>
                <div
                  style={{
                    fontSize: 19,
                    fontWeight: 800,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    letterSpacing: 0,
                  }}
                >
                  {profileName}
                </div>
                <div style={{ fontSize: 13, color: '#475569', marginTop: 5, fontWeight: 600 }}>{profile.roleCh}</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 6, fontSize: 13, color: '#94a3b8' }}>
                  <span
                    style={{
                      width: 12,
                      height: 12,
                      borderRadius: '50%',
                      background: '#d4d4d8',
                      display: 'inline-block',
                    }}
                  />
                  {profileStatus}
                </div>
              </div>
            </div>

            <div style={{ height: 1, background: 'rgba(15, 23, 42, 0.08)', margin: '16px 0 12px' }} />

            <div
              style={{
                fontSize: 12,
                fontWeight: 700,
                color: '#94a3b8',
                marginBottom: 6,
              }}
            >
              {t('office.bioLabel')}
            </div>
            <div
              style={{
                fontSize: 15,
                color: '#111827',
                lineHeight: 1.55,
                minHeight: 46,
              }}
            >
              {profile.duty}
            </div>

            <button
              type="button"
              onClick={() => openChat(profileAgent.agentId)}
              style={{
                width: '100%',
                border: 'none',
                borderRadius: 12,
                height: 34,
                background: '#0f172a',
                color: '#fff',
                fontSize: 14,
                fontWeight: 800,
                cursor: 'pointer',
                marginTop: 14,
              }}
            >
              {t('office.chatWith')}
            </button>
          </div>
        </foreignObject>
      )}
    </svg>
  );
}
