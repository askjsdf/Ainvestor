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
  Conversation,
  ProjectNotes,
  NoteItem,
  AgentRuntime,
  AgentEvent,
  AgentId,
  Unsubscribe,
  ResearchThinkingBlock,
} from '@ainvestor/shared';
import { AGENT_LIST, DUE_DILIGENCE_SUBSTEPS, parseConversationId } from '@ainvestor/shared';
import { client } from '@/services';
import type { MessageRefs } from '@/services/client';
import { tl } from '@/i18n';

function initialRuntimes(): Record<string, AgentRuntime> {
  const map: Record<string, AgentRuntime> = {};
  for (const a of AGENT_LIST) {
    map[a.id] = { agentId: a.id, status: 'idle', latestOutput: tl('src.standby'), progress: 0 };
  }
  return map;
}

/** 一份研究计划的数据（计划卡内容） */
export interface DDPlanData {
  title: string;
  steps: { id: number; dimension?: string; question?: string; why?: string }[];
  sources: string[];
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
  /** 用户自建的自定义群聊（含标题/成员），时间倒序 */
  customConversations: Conversation[];
  /** 每个自定义群聊的消息，key=conversationId */
  customChats: Record<string, ChatMessage[]>;
  /** 当前激活的自定义群聊 id；非空时聊天区显示该群聊（优先于 focusedAgentId） */
  activeConvId: string | null;
  /** 项目笔记（Memory）：已接受正文 + 待确认建议 + 红点 */
  notes: ProjectNotes;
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
    /** 所属会话：null/团队=综合对话 Tab；private=某专家私聊 Tab。据此把研究卡归位 */
    conversationId: string | null;
    plan: { title: string; steps: { id: number; dimension?: string; question: string; why?: string }[]; sources: string[] } | null;
    feed: { kind: string; text: string; at: string }[];
    /** Gemini 式思考块（实时） */
    thinking: { title: string; text: string; sources: { title: string; url: string; site?: string }[] }[];
  };
  /** 深度尽调「5 Tab 计划卡」态（瞬态） */
  dd: {
    phase: 'idle' | 'planning' | 'plan' | 'running';
    title: string;
    plans: { agentId: AgentId; title: string; plan: DDPlanData }[];
    /** 执行期：当前正在跑的专家（用于「只显示当前这一位」思考流） */
    runningAgentId: AgentId | null;
    /** 当前专家的 Gemini 式思考块（切专家时清空） */
    thinking: { title: string; text: string; sources: { title: string; url: string; site?: string }[] }[];
    /** 当前专家的实时进度动作 */
    feed: { kind: string; text: string; at: string }[];
  };
  /** 一键全流程：是否正在自动推进（禁用单阶段操作） */
  autoPipeline: boolean;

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
  /** 固定流程：仅重新生成本阶段报告（就地续版本，不回退游标、不动下游） */
  redoStage: (target: string) => Promise<void>;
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
  /** 深度尽调：开始（先出「5 Tab 计划卡」） */
  startDueDiligence: () => Promise<void>;
  /** 深度尽调：本地更新某 Tab 的计划步骤（内联编辑） */
  setDueDiligencePlan: (agentId: AgentId, plan: DDPlanData) => void;
  /** 深度尽调：确认 5 份计划 → 顺序执行 */
  confirmDueDiligence: () => Promise<void>;
  /** 深度尽调：带调整意见重新规划 */
  replanDueDiligence: (note?: string) => Promise<void>;
  /** 深度尽调：取消/关闭计划卡 */
  cancelDueDiligence: () => void;
  /** 深度尽调：单独重做某一位专家 */
  redoDueDiligenceExpert: (agentId: AgentId) => Promise<void>;
  /** 一键全流程：从当前阶段起自动跑到最后 */
  startFullPipeline: () => Promise<void>;
  /** 一键全流程：停止 */
  stopFullPipeline: () => Promise<void>;
  /** 停止当前阶段的运行（中断在途分析，可随后重试） */
  stopRun: () => Promise<void>;
  /** 团队群聊发言（可 @ 专家；无 @ 默认给总监；refs=引用的文件） */
  sendTeamMessage: (text: string, mentions?: AgentId[], refs?: MessageRefs) => Promise<void>;
  /** 私聊某专家 */
  sendPrivateMessage: (agentId: AgentId, text: string, refs?: MessageRefs) => Promise<void>;
  /** 自定义群聊：新建（拉若干专家开新对话），成功后激活该会话 */
  createConversation: (title: string, members: AgentId[]) => Promise<void>;
  /** 自定义群聊：在当前激活会话发言 */
  sendConversationMessage: (text: string, mentions?: AgentId[], refs?: MessageRefs) => Promise<void>;
  /** 自定义群聊：删除（当前激活的若被删则回到综合对话） */
  deleteConversation: (convId: string) => Promise<void>;
  /** 激活某自定义群聊（null=退出，回到综合/私聊） */
  setActiveConversation: (convId: string | null) => void;
  /** 项目笔记：替换正文（增删改/切换不纳入打分） */
  saveNotes: (items: NoteItem[]) => Promise<void>;
  /** 项目笔记：追加一条正文（划词加入 / 手动） */
  addNoteItem: (text: string, source?: NoteItem['source']) => Promise<void>;
  /** 项目笔记：接受 AI 建议（可带修改） */
  acceptNote: (itemId: string, text?: string) => Promise<void>;
  /** 项目笔记：拒绝 AI 建议 */
  rejectNote: (itemId: string) => Promise<void>;
  /** 项目笔记：清红点（用户查看后） */
  markNotesSeen: () => Promise<void>;
  resolveBlocker: (blockerId: string) => Promise<void>;
  uploadSource: (file: File) => Promise<void>;
  /** 批量上传多份资料（逐个顺序上传，返回失败的文件名列表） */
  uploadSources: (files: File[]) => Promise<string[]>;
  /** 删除单份资料（成功后本地移除） */
  deleteSource: (sourceId: string) => Promise<void>;
  /** 重命名当前项目（同步更新顶栏标题） */
  renameProject: (name: string) => Promise<void>;
  /** 打开/关闭某专家私聊面板（null=关闭） */
  setFocusedAgent: (id: AgentId | null) => void;
  handleEvent: (e: AgentEvent) => void;
}

let unsub: Unsubscribe | null = null;
/**
 * 进入项目的单调递增令牌：每次 enter 自增并记录本次令牌，await 之后若已不是最新令牌，
 * 说明本次 enter 已被后续 enter 取代（切项目 / StrictMode 双调 / HMR 重进）→ 直接作废，
 * 既不写陈旧数据也不建重复订阅。比按 projectId 比较更严格：能挡住"同一项目被重复 enter"导致的双订阅
 * （双订阅会让 research.thinking 等事件被投递两遍 → 思考块重复）。
 */
let enterToken = 0;

/** 把整片消息按会话分桶（团队 / 私聊 / 自定义群聊） */
function bucketize(projectId: string, msgs: ChatMessage[]): {
  teamChat: ChatMessage[];
  privateChats: Record<string, ChatMessage[]>;
  customChats: Record<string, ChatMessage[]>;
} {
  const teamChat: ChatMessage[] = [];
  const privateChats: Record<string, ChatMessage[]> = {};
  const customChats: Record<string, ChatMessage[]> = {};
  for (const m of msgs) {
    const { kind, agentId } = parseConversationId(projectId, m.conversationId);
    if (kind === 'team') teamChat.push(m);
    else if (kind === 'custom') (customChats[m.conversationId] ??= []).push(m);
    else if (agentId) (privateChats[agentId] ??= []).push(m);
  }
  return { teamChat, privateChats, customChats };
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
    customConversations: [],
    customChats: {},
    activeConvId: null,
    notes: { items: [], pending: [], unseen: false },
    focusedAgentId: null,
    agentCards: [],
    loading: false,
    overviewProgress: { feed: [], phase: {} },
    research: { phase: 'idle', agentId: null, title: '', conversationId: null, plan: null, feed: [], thinking: [] },
    dd: { phase: 'idle', title: '', plans: [], runningAgentId: null, thinking: [], feed: [] },
    autoPipeline: false,

    enter: async (projectId) => {
      const myToken = ++enterToken;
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
        s.customConversations = [];
        s.customChats = {};
        s.activeConvId = null;
        s.notes = { items: [], pending: [], unseen: false };
        s.focusedAgentId = null;
        s.agentCards = [];
        s.dd = { phase: 'idle', title: '', plans: [], runningAgentId: null, thinking: [], feed: [] };
        s.autoPipeline = false;
      });

      const [project, sources, run, reports, deliverables, blockers, chat, conversations, notes] = await Promise.all([
        client.getProject(projectId),
        client.listSources(projectId),
        client.getRun(projectId),
        client.listReports(projectId),
        client.listDeliverables(projectId),
        client.listBlockers(projectId),
        client.listChat(projectId),
        client.listConversations(projectId),
        client.getNotes(projectId),
      ]);

      // 防串扰 + 防双订阅：await 期间若已有更晚的 enter（切项目 / StrictMode 双调 / HMR），
      // 本次令牌即过期 → 这批数据是陈旧的，直接作废，既不写入也不订阅。
      if (myToken !== enterToken) return;

      const { teamChat, privateChats, customChats } = bucketize(projectId, chat);

      set((s) => {
        s.project = project;
        s.sources = sources;
        s.run = run;
        s.reports = reports;
        s.deliverables = deliverables;
        s.blockers = blockers;
        s.teamChat = teamChat;
        s.privateChats = privateChats;
        s.customConversations = conversations;
        s.customChats = customChats;
        s.notes = notes;
        // 历史完成报告恢复为团队卡片（仅团队产出，私聊产出不进卡片流）
        s.agentCards = reports
          .filter((r) => r.status === 'ready' && !isScopedReport(projectId, r))
          .map((r) => ({
            key: r.id,
            agentId: r.agentId,
            status: 'ready' as const,
            report: r,
            startedAt: r.createdAt,
          }));
        s.loading = false;
      });

      // close-before-overwrite：赋新订阅前先关旧的，杜绝订阅泄漏（双 WS → 事件重复投递）。
      unsub?.();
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

    redoStage: async (target) => {
      const pid = get().projectId;
      if (pid) await client.redoStage(pid, target);
    },

    startResearch: async (stageId) => {
      const pid = get().projectId;
      if (!pid) return;
      set((s) => { s.research = { phase: 'planning', agentId: null, title: '', conversationId: null, plan: null, feed: [], thinking: [] }; });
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
      set((s) => { s.research = { phase: 'idle', agentId: null, title: '', conversationId: null, plan: null, feed: [], thinking: [] }; }),

    startDueDiligence: async () => {
      const pid = get().projectId;
      if (!pid) return;
      set((s) => { s.dd = { phase: 'planning', title: tl('stage.due_diligence'), plans: [], runningAgentId: null, thinking: [], feed: [] }; });
      await client.startWorkflow(pid, 'due_diligence');
    },

    setDueDiligencePlan: (agentId, plan) =>
      set((s) => {
        const t = s.dd.plans.find((p) => p.agentId === agentId);
        if (t) t.plan = plan;
      }),

    confirmDueDiligence: async () => {
      const pid = get().projectId;
      const plans = get().dd.plans;
      if (!pid || !plans.length) return;
      set((s) => { s.dd.phase = 'running'; s.dd.runningAgentId = null; s.dd.thinking = []; s.dd.feed = []; });
      await client.confirmDueDiligence(
        pid,
        plans.map((p) => ({
          agentId: p.agentId,
          plan: {
            title: p.plan.title,
            steps: p.plan.steps
              .filter((st) => st.question && st.question.trim())
              .map((st) => ({ id: st.id, dimension: st.dimension, question: st.question as string, why: st.why })),
            sources: p.plan.sources,
          },
        })),
      );
    },

    replanDueDiligence: async (note) => {
      const pid = get().projectId;
      if (!pid) return;
      set((s) => { s.dd.phase = 'planning'; });
      await client.replanDueDiligence(pid, note);
    },

    cancelDueDiligence: () =>
      set((s) => { s.dd = { phase: 'idle', title: '', plans: [], runningAgentId: null, thinking: [], feed: [] }; }),

    redoDueDiligenceExpert: async (agentId) => {
      const pid = get().projectId;
      if (pid) await client.redoDueDiligenceExpert(pid, agentId);
    },

    startFullPipeline: async () => {
      const pid = get().projectId;
      if (!pid) return;
      set((s) => { s.autoPipeline = true; });
      await client.startFullPipeline(pid);
    },

    stopFullPipeline: async () => {
      const pid = get().projectId;
      if (pid) await client.stopFullPipeline(pid);
    },

    stopRun: async () => {
      const pid = get().projectId;
      if (pid) await client.stopRun(pid);
    },

    sendTeamMessage: async (text, mentions, refs) => {
      const pid = get().projectId;
      if (pid) await client.sendTeamMessage(pid, text, mentions, refs);
    },

    sendPrivateMessage: async (agentId, text, refs) => {
      const pid = get().projectId;
      if (pid) await client.sendPrivateMessage(pid, agentId, text, refs);
    },

    createConversation: async (title, members) => {
      const pid = get().projectId;
      if (!pid) return;
      const conv = await client.createConversation(pid, title, members);
      set((s) => {
        s.customConversations.unshift(conv);
        s.customChats[conv.id] = [];
        s.activeConvId = conv.id; // 新建后直接进入
        s.focusedAgentId = null;
      });
    },

    sendConversationMessage: async (text, mentions, refs) => {
      const pid = get().projectId;
      const convId = get().activeConvId;
      if (pid && convId) await client.sendConversationMessage(pid, convId, text, mentions, refs);
    },

    deleteConversation: async (convId) => {
      const pid = get().projectId;
      if (!pid) return;
      await client.deleteConversation(pid, convId);
      set((s) => {
        s.customConversations = s.customConversations.filter((c) => c.id !== convId);
        delete s.customChats[convId];
        if (s.activeConvId === convId) s.activeConvId = null; // 回到综合对话
      });
    },

    setActiveConversation: (convId) =>
      set((s) => {
        s.activeConvId = convId;
        if (convId) s.focusedAgentId = null; // 群聊与专家私聊互斥
      }),

    saveNotes: async (items) => {
      const pid = get().projectId;
      if (!pid) return;
      set((s) => { s.notes.items = items; }); // 乐观更新
      const n = await client.saveNotes(pid, items);
      set((s) => { s.notes = n; });
    },

    addNoteItem: async (text, source) => {
      const pid = get().projectId;
      if (!pid) return;
      const n = await client.addNoteItem(pid, text, source);
      set((s) => { s.notes = n; });
    },

    acceptNote: async (itemId, text) => {
      const pid = get().projectId;
      if (!pid) return;
      const n = await client.acceptNotePending(pid, itemId, text);
      set((s) => { s.notes = n; });
    },

    rejectNote: async (itemId) => {
      const pid = get().projectId;
      if (!pid) return;
      const n = await client.rejectNotePending(pid, itemId);
      set((s) => { s.notes = n; });
    },

    markNotesSeen: async () => {
      const pid = get().projectId;
      if (!pid || !get().notes.unseen) return;
      set((s) => { s.notes.unseen = false; }); // 乐观清红点
      await client.markNotesSeen(pid);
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
        // WS 的 source.updated 可能已抢先插入（Word 等秒解析文件）→ 已存在则跳过，
        // 避免重复插入留下一条永远「解析中」的孤儿。WS 版本更权威。
        if (!st.sources.some((x) => x.id === s.id)) st.sources.push(s);
      });
    },

    uploadSources: async (files: File[]) => {
      const pid = get().projectId;
      if (!pid) return [];
      const failed: string[] = [];
      // 顺序上传：避免并发冲击解析/视觉 API，也保证列表按上传顺序追加
      for (const file of files) {
        try {
          const s = await client.uploadSource(pid, file);
          set((st) => {
            if (!st.sources.some((x) => x.id === s.id)) st.sources.push(s);
          });
        } catch {
          failed.push(file.name);
        }
      }
      return failed;
    },

    deleteSource: async (sourceId: string) => {
      const pid = get().projectId;
      if (!pid) return;
      await client.deleteSource(pid, sourceId);
      set((st) => {
        st.sources = st.sources.filter((s) => s.id !== sourceId);
      });
    },

    setFocusedAgent: (id) =>
      set((s) => {
        s.focusedAgentId = id;
        s.activeConvId = null; // 切到综合/专家私聊 → 退出自定义群聊
      }),

    // ============== 事件归约（后端如何驱动前端） ==============
    handleEvent: (e) => {
      // 防串扰（纵深防御）：只处理当前项目的事件。正常每个 WS 只订到本项目，
      // 但切换项目的竞态下可能有旧订阅残留，外来事件必须丢弃，绝不写进当前项目。
      if (e.projectId && e.projectId !== get().projectId) return;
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
      // 深度尽调：5 份计划就绪 → 展示「5 Tab 计划卡」
      if (e.type === 'dd.plan') {
        set((s) => {
          s.dd.phase = 'plan';
          s.dd.title = e.title;
          s.dd.runningAgentId = null;
          s.dd.thinking = [];
          s.dd.feed = [];
          s.dd.plans = e.plans.map((p) => ({
            agentId: p.agentId,
            title: p.title,
            plan: {
              title: p.plan.title,
              steps: p.plan.steps.map((st) => ({ id: st.id, dimension: st.dimension, question: st.question, why: st.why })),
              sources: p.plan.sources,
            },
          }));
        });
        return;
      }
      // 项目笔记变动（起草/AI 建议/接受）→ 刷新笔记 + 红点
      if (e.type === 'notes.updated') {
        set((s) => { s.notes = e.notes; });
        return;
      }
      // 一键全流程：自动驾驶状态
      if (e.type === 'pipeline.auto') {
        set((s) => {
          s.autoPipeline = e.status === 'started' || e.status === 'stage';
        });
        return;
      }
      // 运行终止（失败/超时/被停止）——稳定性方案 L0.1「终态必达」：
      // 清掉一切"运行中"指示，重新放开重试/推进入口，把"永久假卡"降级为"这步结束了，可重试"。
      if (e.type === 'run.failed') {
        set((s) => {
          if (s.run) s.run.status = e.reason === 'stopped' ? 'idle' : 'error';
          // 执行/规划中的深研 → 收敛为 idle（'plan' 态是用户待确认的计划卡，保留）
          if (s.research.phase === 'running' || s.research.phase === 'planning') {
            s.research = { phase: 'idle', agentId: null, title: '', conversationId: null, plan: null, feed: [], thinking: [] };
          }
          if (s.dd.phase === 'running' || s.dd.phase === 'planning') {
            s.dd = { phase: 'idle', title: '', plans: [], runningAgentId: null, thinking: [], feed: [] };
          }
          s.autoPipeline = false;
          // 卡在"撰写中"的工作卡 → 标记 error，避免永久转圈
          for (const c of s.agentCards) if (c.status === 'working') c.status = 'error';
        });
        // 背景调查等运行态藏在 overview.status 里 → 重拉项目元数据，让它从 running 翻出来
        void get().refreshProjectMeta();
        return;
      }
      // Deep research：计划就绪 → 展示计划卡
      if (e.type === 'research.plan') {
        set((s) => {
          s.research.phase = 'plan';
          s.research.agentId = e.agentId;
          s.research.title = e.title;
          s.research.conversationId = e.conversationId ?? null;
          s.research.plan = e.plan;
          s.research.feed = [];
          s.research.thinking = [];
        });
        return;
      }
      // Deep research：思考块（Gemini 式）实时到达
      if (e.type === 'research.thinking') {
        set((s) => {
          // 去重：思考块是完整单元（title+text 唯一），同内容再次到达=重复投递
          // （双订阅 / HMR 重连 / event_log replay 都可能造成）→ 丢弃，避免思考块重复。
          const dup = (arr: ResearchThinkingBlock[]) =>
            arr.some((b) => b.title === e.block.title && b.text === e.block.text);
          // 单阶段深研：走 research 卡
          if (s.research.phase !== 'idle') {
            if (dup(s.research.thinking)) return;
            s.research.thinking.push(e.block);
            return;
          }
          // 尽调执行：桥接到 dd 卡；只显示当前专家 → 切专家时清空
          if (s.dd.phase === 'running') {
            if (s.dd.runningAgentId !== e.agentId) {
              s.dd.runningAgentId = e.agentId;
              s.dd.thinking = [];
              s.dd.feed = [];
            }
            if (dup(s.dd.thinking)) return;
            s.dd.thinking.push(e.block);
          }
        });
        return;
      }
      // Deep research：执行期实时动作（连续相同文本去重，规避 dev 重连 replay 造成的重复）
      if (e.type === 'research.progress') {
        set((s) => {
          if (s.research.phase !== 'idle') {
            const last = s.research.feed[s.research.feed.length - 1];
            if (last && last.text === e.step.text && last.kind === e.step.kind) return;
            s.research.feed.push({ kind: e.step.kind, text: e.step.text, at: e.step.at });
            if (s.research.feed.length > 80) s.research.feed.splice(0, s.research.feed.length - 80);
            return;
          }
          if (s.dd.phase === 'running') {
            if (s.dd.runningAgentId !== e.agentId) {
              s.dd.runningAgentId = e.agentId;
              s.dd.thinking = [];
              s.dd.feed = [];
            }
            const last = s.dd.feed[s.dd.feed.length - 1];
            if (last && last.text === e.step.text && last.kind === e.step.kind) return;
            s.dd.feed.push({ kind: e.step.kind, text: e.step.text, at: e.step.at });
            if (s.dd.feed.length > 80) s.dd.feed.splice(0, s.dd.feed.length - 80);
          }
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
            // 私聊/自定义群聊里的状态不驱动团队办公室（团队视图不该因非团队会话而显示该专家忙碌）
            if (e.conversationId && parseConversationId(pid, e.conversationId).kind !== 'team') break;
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
              const bucket =
                kind === 'team' ? s.teamChat
                : kind === 'custom' ? s.customChats[e.conversationId ?? '']
                : agentId ? s.privateChats[agentId]
                : undefined;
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
            // 深度尽调：5 位专家全部出稿 → 关闭 DD 执行态
            if (s.dd.phase === 'running' && report.status === 'ready') {
              const allDone = DUE_DILIGENCE_SUBSTEPS.every((sub) =>
                s.reports.some((r) => r.agentId === sub.agentId && (r.kind ?? 'report') === 'report' && r.status === 'ready' && (r.isLatest ?? true)),
              );
              if (allDone) s.dd = { phase: 'idle', title: '', plans: [], runningAgentId: null, thinking: [], feed: [] };
            }
            // deep research 报告完成 → 关闭计划卡/进度弹窗
            if (
              s.research.phase === 'running' &&
              report.agentId === s.research.agentId &&
              report.status === 'ready'
            ) {
              s.research = { phase: 'idle', agentId: null, title: '', conversationId: null, plan: null, feed: [], thinking: [] };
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
            if (isScopedReport(pid, e.report)) break;
            const workingIdx = s.agentCards.findIndex(
              (c) => c.agentId === report.agentId && c.status === 'working',
            );
            // deep research 阶段已有实时计划/进度卡 → 不再建"假撰写进度"工作卡（避免重复）
            // 尽调执行期同理：5 位专家的进度由 dd 卡的思考流呈现，不建假工作卡
            const coveredByResearchCard =
              (s.research.phase === 'running' && report.agentId === s.research.agentId) ||
              (s.dd.phase === 'running' && DUE_DILIGENCE_SUBSTEPS.some((sub) => sub.agentId === report.agentId));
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
            const bucket =
              kind === 'team' ? s.teamChat
              : kind === 'custom' ? (s.customChats[msg.conversationId] ??= [])
              : agentId ? (s.privateChats[agentId] ??= [])
              : null;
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

/** 报告是否属于某"独立会话"（私聊 / 自定义群聊）——这类产出不进团队办公室卡片流 */
function isScopedReport(projectId: string, r: Report): boolean {
  if (!r.conversationId) return false;
  return parseConversationId(projectId, r.conversationId).kind !== 'team';
}
