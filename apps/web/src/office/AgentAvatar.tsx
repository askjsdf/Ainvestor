/** 移植自 OpenClaw AgentAvatar.tsx：去 i18n / 去 theme(仅亮色) / 接我们的 officeStore */
import { useState, memo, useRef, useEffect, useCallback, type MouseEvent, type PointerEvent } from 'react';
import type { VisualAgent, AgentVisualStatus } from './types';
import { STATUS_COLORS, STATUS_LABELS, AVATAR } from './geometry';
import { useOfficeStore } from './officeStore';
import { agentAvatar } from '@/lib/avatar';
import { AGENTS } from '@ainvestor/shared';
import { useT } from '@/i18n';

const WALK_BOB_AMPLITUDE = 2;
const WALK_BOB_FREQ = 8;

export const AgentAvatar = memo(function AgentAvatar({
  agent,
  minimal = false,
  isDragging = false,
  onAvatarClick,
  onAvatarPointerDown,
}: {
  agent: VisualAgent;
  minimal?: boolean;
  isDragging?: boolean;
  onAvatarClick?: (agent: VisualAgent, event: MouseEvent<SVGGElement>) => void | false;
  onAvatarPointerDown?: (agent: VisualAgent, event: PointerEvent<SVGGElement>) => void;
}) {
  const t = useT();
  const selectedAgentId = useOfficeStore((s) => s.selectedAgentId);
  const selectAgent = useOfficeStore((s) => s.selectAgent);
  const tickMovement = useOfficeStore((s) => s.tickMovement);
  const [hovered, setHovered] = useState(false);
  const gRef = useRef<SVGGElement>(null);
  const rafRef = useRef<number>(0);
  const lastTimeRef = useRef<number>(0);

  const isSelected = selectedAgentId === agent.id;
  const r = isSelected ? AVATAR.selectedRadius : AVATAR.radius;
  const isWalking = agent.movement !== null;
  const color = STATUS_COLORS[agent.status];
  
  // 获取对应 agent 的 avatarSeed
  const agentMeta = AGENTS[agent.id as keyof typeof AGENTS];
  const avatarUrl = agentMeta ? agentAvatar(agentMeta.avatarSeed) : '';
  
  const clipId = `avatar-clip-${agent.id}`;

  const displayName =
    agent.name.length > AVATAR.nameLabelMaxChars
      ? `${agent.name.slice(0, AVATAR.nameLabelMaxChars)}…`
      : agent.name;

  const agentIdRef = useRef(agent.id);
  agentIdRef.current = agent.id;

  const animate = useCallback(
    (time: number) => {
      if (!gRef.current) return;
      const delta = lastTimeRef.current ? (time - lastTimeRef.current) / 1000 : 0.016;
      lastTimeRef.current = time;

      tickMovement(agentIdRef.current, delta);

      const a = useOfficeStore.getState().agents[agentIdRef.current];
      if (!a) return;

      let bobY = 0;
      let walkScale = 1;
      if (a.movement) {
        const p = a.movement.progress;
        const elapsed = (Date.now() - a.movement.startTime) / 1000;
        bobY = Math.sin(elapsed * WALK_BOB_FREQ * Math.PI * 2) * WALK_BOB_AMPLITUDE;
        if (p < 0.1) walkScale = 0.9 + p;
        else if (p > 0.9) {
          const tt = (p - 0.9) / 0.1;
          walkScale = 1 - 0.05 * Math.sin(tt * Math.PI);
        }
      }

      gRef.current.setAttribute(
        'transform',
        `translate(${a.position.x}, ${a.position.y + bobY}) scale(${walkScale})`,
      );

      if (a.movement) rafRef.current = requestAnimationFrame(animate);
    },
    [tickMovement],
  );

  useEffect(() => {
    if (isWalking) {
      lastTimeRef.current = 0;
      rafRef.current = requestAnimationFrame(animate);
    }
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [isWalking, animate]);

  const handleClick = useCallback(
    (event: MouseEvent<SVGGElement>) => {
      event.stopPropagation();
      if (onAvatarClick?.(agent, event) === false) return;
      selectAgent(agent.id);
    },
    [agent, onAvatarClick, selectAgent],
  );

  const handlePointerDown = useCallback(
    (event: PointerEvent<SVGGElement>) => {
      onAvatarPointerDown?.(agent, event);
    },
    [agent, onAvatarPointerDown],
  );

  return (
    <g
      ref={gRef}
      data-agent-id={agent.id}
      transform={`translate(${agent.position.x}, ${agent.position.y})`}
      style={{ cursor: isDragging ? 'grabbing' : 'grab', touchAction: 'none' }}
      onClick={handleClick}
      onPointerDown={handlePointerDown}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      {isSelected && !minimal && (
        <circle r={r + 8} fill={color} opacity={0.12} style={{ filter: `drop-shadow(0 0 4px ${color})` }} />
      )}

      <StatusRing status={agent.status} r={r} color={color} isWalking={isWalking} />

      <defs>
        <clipPath id={clipId}>
          <circle r={r - 2} />
        </clipPath>
      </defs>
      <circle r={r - 2} fill="#f8fafc" />
      <g clipPath={`url(#${clipId})`}>
        <foreignObject x={-r + 2} y={-r + 2} width={r * 2 - 4} height={r * 2 - 4}>
          <img
            src={avatarUrl}
            alt=""
            style={{
              width: '100%',
              height: '100%',
              borderRadius: '50%',
              objectFit: 'contain',
              transform: 'translateY(4%) scale(0.9)',
            }}
          />
        </foreignObject>
      </g>

      {agent.status === 'thinking' && !minimal && <ThinkingDots r={r} />}

      {agent.status === 'error' && !minimal && (
        <g transform={`translate(${r * 0.65}, ${-r * 0.65})`}>
          <circle r={7} fill="#ef4444" />
          <text textAnchor="middle" dy="4" fontSize="10" fill="#fff" fontWeight="bold">
            !
          </text>
        </g>
      )}

      {agent.status === 'speaking' && !minimal && <SpeakingIndicator r={r} />}

      {agent.status === 'tool_calling' && agent.currentTool && !minimal && (
        <foreignObject x={-50} y={r + 2} width={100} height={20} style={{ pointerEvents: 'none' }}>
          <div style={{ display: 'flex', justifyContent: 'center' }}>
            <span
              style={{
                fontSize: '9px',
                fontWeight: 600,
                color: '#fff',
                backgroundColor: '#f59e0b',
                borderRadius: '4px',
                padding: '1px 6px',
                whiteSpace: 'nowrap',
                maxWidth: '90px',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {agent.currentTool.name}
            </span>
          </div>
        </foreignObject>
      )}

      {!minimal && (
        <foreignObject
          x={-60}
          y={r + (agent.status === 'tool_calling' && agent.currentTool ? 18 : 4)}
          width={120}
          height={22}
          style={{ pointerEvents: 'none' }}
        >
          <div style={{ display: 'flex', justifyContent: 'center' }}>
            <span
              title={agent.name}
              style={{
                fontSize: '11px',
                fontWeight: 600,
                color: '#475569',
                backgroundColor: 'rgba(255,255,255,0.8)',
                backdropFilter: 'blur(6px)',
                borderRadius: '6px',
                padding: '1px 8px',
                whiteSpace: 'nowrap',
                border: '1px solid rgba(0,0,0,0.06)',
              }}
            >
              {displayName}
            </span>
          </div>
        </foreignObject>
      )}

      {hovered && !minimal && (
        <foreignObject x={-80} y={-r - 38} width={160} height={32} style={{ pointerEvents: 'none' }}>
          <div style={{ display: 'flex', justifyContent: 'center' }}>
            <span
              style={{
                fontSize: '11px',
                fontWeight: 500,
                color: '#374151',
                backgroundColor: 'rgba(255,255,255,0.92)',
                backdropFilter: 'blur(8px)',
                borderRadius: '8px',
                padding: '4px 10px',
                whiteSpace: 'nowrap',
                boxShadow: '0 3px 6px rgba(0,0,0,0.06)',
                border: '1px solid rgba(0,0,0,0.06)',
              }}
            >
              {agent.name} · {t(STATUS_LABELS[agent.status])}
            </span>
          </div>
        </foreignObject>
      )}
    </g>
  );
});

function StatusRing({
  status,
  r,
  color,
  isWalking,
}: {
  status: AgentVisualStatus;
  r: number;
  color: string;
  isWalking: boolean;
}) {
  const animStyle = isWalking ? {} : getStatusRingAnimation(status);
  const dashArray = isWalking ? '4 3' : undefined;
  const strokeColor = isWalking ? '#050505' : color;
  return (
    <circle
      r={r}
      fill="none"
      stroke={strokeColor}
      strokeWidth={AVATAR.strokeWidth}
      strokeDasharray={dashArray}
      style={{ transition: 'stroke 300ms ease', ...animStyle }}
    />
  );
}

function getStatusRingAnimation(status: AgentVisualStatus): React.CSSProperties {
  switch (status) {
    case 'thinking':
      return { animation: 'agent-pulse 1.5s ease-in-out infinite' };
    case 'tool_calling':
      return { animation: 'agent-pulse 2s ease-in-out infinite', strokeDasharray: '6 3' };
    case 'speaking':
      return { animation: 'agent-pulse 1s ease-in-out infinite' };
    case 'error':
      return { animation: 'agent-blink 0.8s ease-in-out infinite' };
    default:
      return {};
  }
}

function ThinkingDots({ r }: { r: number }) {
  return (
    <g transform={`translate(${r * 0.55}, ${-r * 0.7})`}>
      {[0, 1, 2].map((i) => (
        <circle
          key={i}
          cx={i * 5}
          cy={0}
          r={2}
          fill="#050505"
          style={{ animation: `thinking-dots 1.2s ease-in-out ${i * 0.15}s infinite` }}
        />
      ))}
    </g>
  );
}

function SpeakingIndicator({ r }: { r: number }) {
  return (
    <g transform={`translate(${r * 0.55}, ${-r * 0.75})`}>
      <circle r={7} fill="#050505" opacity={0.9}>
        <animate attributeName="r" values="6;8;6" dur="1.5s" repeatCount="indefinite" />
        <animate attributeName="opacity" values="0.9;0.5;0.9" dur="1.5s" repeatCount="indefinite" />
      </circle>
      <g transform="translate(-4.5,-4.5) scale(0.45)">
        <path
          fill="#fff"
          fillRule="evenodd"
          d="M3.43 2.524A41.29 41.29 0 0110 2c2.236 0 4.43.18 6.57.524 1.437.231 2.43 1.49 2.43 2.902v5.148c0 1.413-.993 2.67-2.43 2.902a41.102 41.102 0 01-3.55.414c-.28.02-.521.18-.643.413l-1.712 3.293a.75.75 0 01-1.33 0l-1.713-3.293a.783.783 0 00-.642-.413 41.108 41.108 0 01-3.55-.414C1.993 13.245 1 11.986 1 10.574V5.426c0-1.413.993-2.67 2.43-2.902z"
          clipRule="evenodd"
        />
      </g>
    </g>
  );
}
