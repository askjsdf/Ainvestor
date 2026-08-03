/**
 * 办公室可视化（M6：已接入移植自 OpenClaw 的等距渲染层）。
 * 本组件是「桥接」：把我们 workstationStore 的 agentRuntimes/run 同步给 officeStore，
 * 由 FloorPlan 渲染。后端真实事件到位后，这条桥不变。
 */
import { useEffect } from 'react';
import { AGENT_LIST, type AgentRuntimeStatus } from '@ainvestor/shared';
import { useWorkstationStore } from '@/store/workstationStore';
import { FloorPlan } from '@/office/FloorPlan';
import { useOfficeStore, type SyncItem } from '@/office/officeStore';
import type { AgentVisualStatus, AgentZone } from '@/office/types';
import type { DeskZone } from '@ainvestor/shared';
import { useT } from '@/i18n';

const STATUS_MAP: Record<AgentRuntimeStatus, AgentVisualStatus> = {
  idle: 'idle',
  thinking: 'thinking',
  analyzing: 'thinking',
  writing: 'thinking',
  scanning: 'thinking',
  tool_calling: 'tool_calling',
  speaking: 'speaking',
  meeting: 'speaking',
  blocked: 'error',
  done: 'idle',
  error: 'error',
};

const ZONE_MAP: Record<DeskZone, AgentZone> = {
  director: 'desk',
  screening: 'desk',
  diligence: 'desk',
  decision: 'hotDesk',
  meeting: 'meeting',
};

/** 触发"走进会议室"的工作流（节点运行中时其参与者聚集） */
const MEETING_WORKFLOWS = new Set(['devils_advocate', 'ic_decision']);

interface Props {
  onOpenConversation?: () => void;
}

export function OfficeView({ onOpenConversation }: Props) {
  const t = useT();
  const runtimes = useWorkstationStore((s) => s.agentRuntimes);
  const run = useWorkstationStore((s) => s.run);
  const setFocusedAgent = useWorkstationStore((s) => s.setFocusedAgent);
  const sync = useOfficeStore((s) => s.sync);

  // 同步 workstation → office
  useEffect(() => {
    const meetingNode = run?.nodes.find(
      (n) => n.status === 'running' && MEETING_WORKFLOWS.has(n.workflowId),
    );
    const meetingSet = new Set<string>(meetingNode?.agentIds ?? []);

    const items: SyncItem[] = AGENT_LIST.map((meta) => {
      const rt = runtimes[meta.id];
      const status = STATUS_MAP[rt?.status ?? 'idle'];
      const active = rt && rt.status !== 'idle' && rt.status !== 'done';
      return {
        id: meta.id,
        name: t('agent.' + meta.id),
        status,
        toolName: rt?.status === 'tool_calling' ? (rt.latestOutput?.slice(0, 8) || t('office.tool')) : null,
        bubbleText: active ? rt.latestOutput : null,
        homeZone: ZONE_MAP[meta.zone],
        inMeeting: meetingSet.has(meta.id) || rt?.status === 'meeting',
      };
    });
    sync(items);
  }, [runtimes, run, sync]);

  return (
      <div className="ios26-office-canvas h-full w-full overflow-hidden p-4">
      <FloorPlan
        onOpenChat={(agentId) => {
          setFocusedAgent(agentId);
          onOpenConversation?.();
        }}
      />
    </div>
  );
}
