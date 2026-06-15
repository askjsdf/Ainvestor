import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import type {
  Project,
  Source,
  Run,
  Report,
  Deliverable,
  Blocker,
  ChatMessage,
  AgentRuntime,
  AgentEvent,
  AgentId,
  Unsubscribe,
} from '@ainvestor/shared';
import { AGENT_LIST, parseConversationId } from '@ainvestor/shared';
import { client } from '@/services';
import type { MessageRefs } from '@/services/client';

function initialRuntimes(): Record<string, AgentRuntime> {
  const map: Record<string, AgentRuntime> = {};
  for (const a of AGENT_LIST) {
    map[a.id] = { agentId: a.id, status: 'idle', latestOutput: '待命', progress: 0 };
  }
  return map;
}

/** 聊天流中的 Agent 工作卡片状态（团队群聊专用） */
export interface AgentCard {
  /** 唯一键：工作中为 `working_{agentId}_{at}`，完成后改为 report.id */
  key: string;
  agentId: AgentId;
  /** working=正在写; ready=完成可点击; error=失败 */
  status: 'working' | 'ready' | 'error';
  report?: Report;
  /** 卡片出现时间，用于与聊天消息混排排序 */
  startedAt: string;
}

interface WorkstationState {
  projectId: string | null;
  project: Project | null;
  sources: Source[];
  run: Run | null;
  agentRuntimes: Record<string, AgentRuntime>;
  reports: Report[];
  deliverables: Deliverable[];
  blockers: Blocker[];
  /** 团队群聊消息（共享时间线） */
  teamChat: ChatMessage[];
  /** 每个专家的私聊消息（独立上下文），key=agentId */
  privateChats: Record<string, ChatMessage[]>;
  /** 当前打开私聊面板的专家；null=未打开（看团队群聊） */
  focusedAgentId: AgentId | null;
  agentCards: AgentCard[];
  loading: boolean;

  enter: (projectId: string) => Promise<void>;
  leave: () => void;
  startWorkflow: (workflowId: string) => Promise<void>;
  /** 团队群聊发言（可 @ 专家；无 @ 默认给总监；refs=引用的文件） */
  sendTeamMessage: (text: string, mentions?: AgentId[], refs?: MessageRefs) => Promise<void>;
  /** 私聊某专家 */
  sendPrivateMessage: (agentId: AgentId, text: string, refs?: MessageRefs) => Promise<void>;
  resolveBlocker: (blockerId: string) => Promise<void>;
  uploadSource: (file: File) => Promise<void>;
  /** 重命名当前项目（同步更新顶栏标题） */
  renameProject: (name: string) => Promise<void>;
  /** 打开/关闭某专家私聊面板（null=关闭） */
  setFocusedAgent: (id: AgentId | null) => void;
  handleEvent: (e: AgentEvent) => void;
}

let unsub: Unsubscribe | null = null;

/** 把整片消息按会话分桶 */
function bucketize(projectId: string, msgs: ChatMessage[]): {
  teamChat: ChatMessage[];
  privateChats: Record<string, ChatMessage[]>;
} {
  const teamChat: ChatMessage[] = [];
  const privateChats: Record<string, ChatMessage[]> = {};
  for (const m of msgs) {
    const { kind, agentId } = parseConversationId(projectId, m.conversationId);
    if (kind === 'team') teamChat.push(m);
    else if (agentId) (privateChats[agentId] ??= []).push(m);
  }
  return { teamChat, privateChats };
}

export const useWorkstationStore = create<WorkstationState>()(
  immer((set, get) => ({
    projectId: null,
    project: null,
    sources: [],
    run: null,
    agentRuntimes: initialRuntimes(),
    reports: [],
    deliverables: [],
    blockers: [],
    teamChat: [],
    privateChats: {},
    focusedAgentId: null,
    agentCards: [],
    loading: false,

    enter: async (projectId) => {
      unsub?.();
      set((s) => {
        s.loading = true;
        s.projectId = projectId;
        s.project = null;
        s.sources = [];
        s.run = null;
        s.agentRuntimes = initialRuntimes();
        s.reports = [];
        s.deliverables = [];
        s.blockers = [];
        s.teamChat = [];
        s.privateChats = {};
        s.focusedAgentId = null;
        s.agentCards = [];
      });

      const [project, sources, run, reports, deliverables, blockers, chat] = await Promise.all([
        client.getProject(projectId),
        client.listSources(projectId),
        client.getRun(projectId),
        client.listReports(projectId),
        client.listDeliverables(projectId),
        client.listBlockers(projectId),
        client.listChat(projectId),
      ]);

      const { teamChat, privateChats } = bucketize(projectId, chat);

      set((s) => {
        s.project = project;
        s.sources = sources;
        s.run = run;
        s.reports = reports;
        s.deliverables = deliverables;
        s.blockers = blockers;
        s.teamChat = teamChat;
        s.privateChats = privateChats;
        // 历史完成报告恢复为团队卡片（仅团队产出，私聊产出不进卡片流）
        s.agentCards = reports
          .filter((r) => r.status === 'ready' && !isPrivateReport(projectId, r))
          .map((r) => ({
            key: r.id,
            agentId: r.agentId,
            status: 'ready' as const,
            report: r,
            startedAt: r.createdAt,
          }));
        s.loading = false;
      });

      unsub = client.subscribe(projectId, (e) => get().handleEvent(e));
    },

    leave: () => {
      unsub?.();
      unsub = null;
    },

    startWorkflow: async (workflowId) => {
      const pid = get().projectId;
      if (pid) await client.startWorkflow(pid, workflowId);
    },

    sendTeamMessage: async (text, mentions, refs) => {
      const pid = get().projectId;
      if (pid) await client.sendTeamMessage(pid, text, mentions, refs);
    },

    sendPrivateMessage: async (agentId, text, refs) => {
      const pid = get().projectId;
      if (pid) await client.sendPrivateMessage(pid, agentId, text, refs);
    },

    renameProject: async (name) => {
      const pid = get().projectId;
      if (!pid) return;
      const p = await client.renameProject(pid, name);
      set((s) => {
        if (s.project) s.project.name = p.name;
      });
    },

    resolveBlocker: async (blockerId) => {
      const pid = get().projectId;
      if (pid) await client.intervene({ kind: 'resolve_blocker', projectId: pid, payload: { blockerId } });
    },

    uploadSource: async (file: File) => {
      const pid = get().projectId;
      if (!pid) return;
      const s = await client.uploadSource(pid, file);
      set((st) => {
        st.sources.push(s);
      });
    },

    setFocusedAgent: (id) =>
      set((s) => {
        s.focusedAgentId = id;
      }),

    // ============== 事件归约（后端如何驱动前端） ==============
    handleEvent: (e) =>
      set((s) => {
        const pid = s.projectId ?? '';
        switch (e.type) {
          case 'run.started': {
            s.run = { id: e.runId, projectId: e.projectId, status: 'running', nodes: e.nodes, createdAt: e.at };
            break;
          }
          case 'node.started': {
            const n = s.run?.nodes.find((x) => x.id === e.nodeId);
            if (n) {
              n.status = 'running';
              n.startedAt = e.at;
            }
            break;
          }
          case 'node.completed': {
            const n = s.run?.nodes.find((x) => x.id === e.nodeId);
            if (n) {
              n.status = 'completed';
              n.progress = 100;
              n.completedAt = e.at;
            }
            break;
          }
          case 'agent.status': {
            // 私聊里的状态不驱动团队办公室（团队视图不该因 1:1 私聊而显示该专家忙碌）
            if (e.conversationId && parseConversationId(pid, e.conversationId).kind === 'private') break;
            const rt = s.agentRuntimes[e.agentId];
            if (rt) {
              rt.status = e.status;
              if (e.latestOutput !== undefined) rt.latestOutput = e.latestOutput;
              if (e.progress !== undefined) rt.progress = e.progress;
            }
            // 注意：工作卡片不再由状态驱动，改由 agent.output 的报告生命周期驱动（见下）
            break;
          }
          case 'agent.token': {
            if (e.target === 'chat') {
              const { kind, agentId } = parseConversationId(pid, e.conversationId ?? '');
              const bucket = kind === 'team' ? s.teamChat : agentId ? s.privateChats[agentId] : undefined;
              const msg = bucket?.find((m) => m.id === e.targetId);
              if (msg) msg.content += e.delta;
            } else {
              const rep = s.reports.find((r) => r.id === e.targetId);
              if (rep) rep.markdown += e.delta;
            }
            break;
          }
          case 'agent.output': {
            const idx = s.reports.findIndex((r) => r.id === e.report.id);
            if (idx >= 0) s.reports[idx] = e.report;
            else s.reports.push(e.report);
            const report = e.report;
            // 新版本到达 → 同 lineage 的旧版本标记为非最新（与后端一致，避免刷新前重复显示）
            if (report.lineageId && report.status === 'ready') {
              for (const other of s.reports) {
                if (other.id !== report.id && other.lineageId === report.lineageId) other.isLatest = false;
              }
              // 移除被顶替版本的已完成卡片
              s.agentCards = s.agentCards.filter(
                (c) => !(c.status === 'ready' && !!c.report && c.report.lineageId === report.lineageId && c.report.id !== report.id),
              );
            }
            // 卡片完全由报告生命周期驱动；私聊产出不进团队卡片流
            if (isPrivateReport(pid, e.report)) break;
            const workingIdx = s.agentCards.findIndex(
              (c) => c.agentId === report.agentId && c.status === 'working',
            );
            if (report.status === 'streaming' || report.status === 'draft') {
              // 报告开始 → 建一张工作卡（每个 agent 同时只有一张）
              if (workingIdx < 0) {
                s.agentCards.push({
                  key: `working_${report.agentId}_${report.id}`,
                  agentId: report.agentId,
                  status: 'working',
                  startedAt: e.at,
                });
              }
            } else if (report.status === 'ready' && workingIdx >= 0) {
              s.agentCards[workingIdx].key = report.id;
              s.agentCards[workingIdx].status = 'ready';
              s.agentCards[workingIdx].report = report;
            } else if (report.status === 'error' && workingIdx >= 0) {
              s.agentCards[workingIdx].status = 'error';
            }
            break;
          }
          case 'chat.message':
          case 'meeting.message': {
            const msg = e.message;
            const { kind, agentId } = parseConversationId(pid, msg.conversationId);
            const bucket = kind === 'team' ? s.teamChat : agentId ? (s.privateChats[agentId] ??= []) : null;
            if (!bucket) break;
            const idx = bucket.findIndex((m) => m.id === msg.id);
            if (idx >= 0) bucket[idx] = msg;
            else bucket.push(msg);
            break;
          }
          case 'blocker.raised': {
            s.blockers.push(e.blocker);
            break;
          }
          case 'blocker.resolved': {
            const b = s.blockers.find((x) => x.id === e.blockerId);
            if (b) b.status = 'resolved';
            break;
          }
          case 'deliverable.updated': {
            const idx = s.deliverables.findIndex((d) => d.id === e.deliverable.id);
            if (idx >= 0) s.deliverables[idx] = e.deliverable;
            else s.deliverables.push(e.deliverable);
            break;
          }
          case 'run.completed': {
            if (s.run) s.run.status = 'completed';
            break;
          }
          case 'error': {
            if (s.run) s.run.status = 'error';
            break;
          }
        }
      }),
  })),
);

/** 报告是否属于某私聊（conversationId 为 private） */
function isPrivateReport(projectId: string, r: Report): boolean {
  if (!r.conversationId) return false;
  return parseConversationId(projectId, r.conversationId).kind === 'private';
}
