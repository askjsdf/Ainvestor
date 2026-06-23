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
  /** 背景调查实时进度（瞬态，不落库）：滚动动作流 + 每模块当前动作 */
  overviewProgress: {
    feed: { moduleKey: string; kind: string; text: string; at: string }[];
    phase: Record<string, string>;
  };
  /** Deep research 计划卡 + 执行态（瞬态） */
  research: {
    phase: 'idle' | 'planning' | 'plan' | 'running';
    agentId: AgentId | null;
    title: string;
    plan: { title: string; steps: { id: number; dimension?: string; question: string; why?: string }[]; sources: string[] } | null;
    feed: { kind: string; text: string; at: string }[];
    /** Gemini 式思考块（实时） */
    thinking: { title: string; text: string; sources: { title: string; url: string; site?: string }[] }[];
  };

  enter: (projectId: string) => Promise<void>;
  leave: () => void;
  startWorkflow: (workflowId: string) => Promise<void>;
  /** 重新拉取项目元数据（含 overview）—— overview.updated 事件后调用 */
  refreshProjectMeta: () => Promise<void>;
  /** 项目总览：单模块重试/更新 */
  retryOverviewModule: (moduleKey: string) => Promise<void>;
  /** 固定流程：进入下一步（游标前进） */
  advanceStage: () => Promise<void>;
  /** 固定流程：回到某更早阶段（游标后退） */
  gotoStage: (target: string) => Promise<void>;
  /** Deep research：开始某阶段（先出计划卡） */
  startResearch: (stageId: string) => Promise<void>;
  /** Deep research：本地更新计划卡内容（用户内联编辑） */
  setResearchPlan: (plan: WorkstationState['research']['plan']) => void;
  /** Deep research：确认计划 → 执行 */
  confirmResearch: () => Promise<void>;
  /** Deep research：让 AI 带调整意见重新规划 */
  replanResearch: (note?: string) => Promise<void>;
  /** Deep research：取消/关闭计划卡 */
  cancelResearch: () => void;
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
    overviewProgress: { feed: [], phase: {} },
    research: { phase: 'idle', agentId: null, title: '', plan: null, feed: [], thinking: [] },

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

    refreshProjectMeta: async () => {
      const pid = get().projectId;
      if (!pid) return;
      const p = await client.getProject(pid);
      if (p) set((s) => { s.project = p; });
    },

    retryOverviewModule: async (moduleKey) => {
      const pid = get().projectId;
      if (pid) await client.retryOverviewModule(pid, moduleKey);
    },

    advanceStage: async () => {
      const pid = get().projectId;
      if (pid) await client.advanceStage(pid);
    },

    gotoStage: async (target) => {
      const pid = get().projectId;
      if (pid) await client.gotoStage(pid, target);
    },

    startResearch: async (stageId) => {
      const pid = get().projectId;
      if (!pid) return;
      set((s) => { s.research = { phase: 'planning', agentId: null, title: '', plan: null, feed: [], thinking: [] }; });
      await client.startWorkflow(pid, stageId);
    },

    setResearchPlan: (plan) =>
      set((s) => { s.research.plan = plan; }),

    confirmResearch: async () => {
      const pid = get().projectId;
      const { plan } = get().research;
      if (!pid || !plan) return;
      set((s) => { s.research.phase = 'running'; s.research.feed = []; s.research.thinking = []; });
      await client.confirmResearch(pid, plan);
    },

    replanResearch: async (note) => {
      const pid = get().projectId;
      if (!pid) return;
      set((s) => { s.research.phase = 'planning'; s.research.feed = []; s.research.thinking = []; });
      await client.replanResearch(pid, note);
    },

    cancelResearch: () =>
      set((s) => { s.research = { phase: 'idle', agentId: null, title: '', plan: null, feed: [], thinking: [] }; }),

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
    handleEvent: (e) => {
      // 固定流程游标变更 → 重拉项目元数据（含 currentStage）
      if (e.type === 'stage.changed') {
        void get().refreshProjectMeta();
        return;
      }
      // 项目总览更新 → 异步重拉项目元数据（含 overview）
      if (e.type === 'overview.updated') {
        if (e.scope === 'all' && e.status === 'running') set((s) => { s.overviewProgress = { feed: [], phase: {} }; });
        void get().refreshProjectMeta();
        return;
      }
      // Deep research：计划就绪 → 展示计划卡
      if (e.type === 'research.plan') {
        set((s) => {
          s.research.phase = 'plan';
          s.research.agentId = e.agentId;
          s.research.title = e.title;
          s.research.plan = e.plan;
          s.research.feed = [];
          s.research.thinking = [];
        });
        return;
      }
      // Deep research：思考块（Gemini 式）实时到达
      if (e.type === 'research.thinking') {
        set((s) => {
          if (s.research.phase === 'idle') return;
          s.research.thinking.push(e.block);
        });
        return;
      }
      // Deep research：执行期实时动作（连续相同文本去重，规避 dev 重连 replay 造成的重复）
      if (e.type === 'research.progress') {
        set((s) => {
          if (s.research.phase === 'idle') return;
          const last = s.research.feed[s.research.feed.length - 1];
          if (last && last.text === e.step.text && last.kind === e.step.kind) return;
          s.research.feed.push({ kind: e.step.kind, text: e.step.text, at: e.step.at });
          if (s.research.feed.length > 80) s.research.feed.splice(0, s.research.feed.length - 80);
        });
        return;
      }
      // 背景调查实时动作流
      if (e.type === 'overview.progress') {
        set((s) => {
          const p = s.overviewProgress ?? { feed: [], phase: {} };
          p.phase[e.moduleKey] = e.step.text;
          p.feed.push({ moduleKey: e.moduleKey, kind: e.step.kind, text: e.step.text, at: e.step.at });
          if (p.feed.length > 80) p.feed.splice(0, p.feed.length - 80);
        });
        return;
      }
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
            // deep research 报告完成 → 关闭计划卡/进度弹窗
            if (
              s.research.phase === 'running' &&
              report.agentId === s.research.agentId &&
              report.status === 'ready'
            ) {
              s.research = { phase: 'idle', agentId: null, title: '', plan: null, feed: [], thinking: [] };
            }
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
            // deep research 阶段已有实时计划/进度卡 → 不再建"假撰写进度"工作卡（避免重复）
            const coveredByResearchCard = s.research.phase === 'running' && report.agentId === s.research.agentId;
            if (report.status === 'streaming' || report.status === 'draft') {
              // 报告开始 → 建一张工作卡（每个 agent 同时只有一张）
              if (workingIdx < 0 && !coveredByResearchCard) {
                s.agentCards.push({
                  key: `working_${report.agentId}_${report.id}`,
                  agentId: report.agentId,
                  status: 'working',
                  startedAt: e.at,
                });
              }
            } else if (report.status === 'ready') {
              if (workingIdx >= 0) {
                s.agentCards[workingIdx].key = report.id;
                s.agentCards[workingIdx].status = 'ready';
                s.agentCards[workingIdx].report = report;
              } else if (!s.agentCards.some((c) => c.key === report.id)) {
                // deep research 报告（无工作卡）→ 直接补一张完成卡到对话流（#3）
                s.agentCards.push({ key: report.id, agentId: report.agentId, status: 'ready', report, startedAt: e.at });
              }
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
          case 'source.updated': {
            const idx = s.sources.findIndex((x) => x.id === e.source.id);
            if (idx >= 0) s.sources[idx] = e.source;
            else s.sources.push(e.source);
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
      });
    },
  })),
);

/** 报告是否属于某私聊（conversationId 为 private） */
function isPrivateReport(projectId: string, r: Report): boolean {
  if (!r.conversationId) return false;
  return parseConversationId(projectId, r.conversationId).kind === 'private';
}
