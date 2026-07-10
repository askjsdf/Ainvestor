/**
 * 工作流规格（声明式定义）。
 * WorkflowStep 描述"谁干、怎么干、用什么材料"；WorkflowRunner 负责执行。
 * 9 个固定工作流是代码写死的可靠地基；未来 compose_and_run 动态组装走同一套规格。
 */

import type { AgentId } from './agents';

// ─── Step 类型 ────────────────────────────────────────────────────────────────

/** 让一个或多个 Agent 写报告 */
export interface AgentStep {
  type: 'agents';
  agents: AgentId[];
  /** true = 同时跑；false = 依次跑（前一个结果可补进后一个上下文） */
  parallel: boolean;
  /** 需要从黑板取哪些材料：'sources' = 用户上传的文件；AgentId = 该专家之前的报告 */
  inputs: Array<'sources' | AgentId>;
  /** 总监动态编排时注入的"本次侧重点"，写进该步 agent 的报告提示词 */
  focus?: string;
}

/** 生成一份文档（Word / PPT），内容来自已完成的报告 */
export interface DocumentStep {
  type: 'document';
  format: 'word' | 'ppt';
  name: string;
  /** 指定只取哪些 agent 的报告（不填 = 取所有 ready 报告） */
  fromAgents?: AgentId[];
}

/** 嵌套引用另一个工作流（用于 full_analysis 串起其他工作流） */
export interface WorkflowRefStep {
  type: 'workflow';
  workflowId: string;
}

/** 一场真·会议：主持人开场 → 专家依次发言（后者可见前者发言、可交锋）→ 主持人总结 */
export interface MeetingStep {
  type: 'meeting';
  /** 参会专家，按发言顺序 */
  agents: AgentId[];
  /** 会议议题 */
  topic?: string;
  /** 会议背景材料：'sources' + 上游专家报告 */
  inputs?: Array<'sources' | AgentId>;
}

/** AI 二次综合产出：把已有报告综合成新的 memo / deck 文档（非简单拼接） */
export interface SynthesizeStep {
  type: 'synthesize';
  kind: 'memo' | 'deck';
  /** 执笔角色 */
  agent: AgentId;
  focus?: string;
}

export type WorkflowStep = AgentStep | DocumentStep | WorkflowRefStep | MeetingStep | SynthesizeStep;

export type WorkflowCategory = 'analysis' | 'document';

// ─── WorkflowDef ─────────────────────────────────────────────────────────────

export interface WorkflowDef {
  id: string;
  title: string;
  desc: string;
  category: WorkflowCategory;
  icon: string;
  steps: WorkflowStep[];
  /** 派生：本工作流直接涉及的 agent（供前端 run.nodes 展示用） */
  agentIds: AgentId[];
}

// ─── 9 个固定工作流 ────────────────────────────────────────────────────────────

export const WORKFLOW_DEFS: WorkflowDef[] = [
  // ⓪ 背景调查（建立项目总览：BP 提取 + 外部交叉验证 + 资料缺口）。
  //    steps 为空：不走常规报告流程，由 orchestrator.runWorkflow 特判路由到 runBackgroundCheck。
  {
    id: 'background_check',
    title: '背景调查',
    desc: 'BP 提取 + 外部交叉验证 + 资料缺口，生成项目总览',
    category: 'analysis',
    icon: 'ScanSearch',
    agentIds: [],
    steps: [],
  },

  // ① 初筛
  {
    id: 'preliminary_screening',
    title: '初筛分析',
    desc: 'BP 解读，12 维度评分 + 雷达图，出初筛报告',
    category: 'analysis',
    icon: 'Search',
    agentIds: ['preliminary_screening'],
    steps: [
      { type: 'agents', agents: ['preliminary_screening'], parallel: false, inputs: ['sources'] },
    ],
  },

  // ② 尽调（五专家顺序执行，逐个输出结果）
  {
    id: 'due_diligence',
    title: '启动尽调',
    desc: '技术 → 业务 → 市场 → 法务 → 财务 五专家顺序深度尽调，逐个显示结果',
    category: 'analysis',
    icon: 'Layers',
    agentIds: ['tech_savvy_master', 'business_analyst', 'market_researcher', 'legal_expert', 'financial_analyst'],
    steps: [
      {
        type: 'agents',
        agents: ['tech_savvy_master', 'business_analyst', 'market_researcher', 'legal_expert', 'financial_analyst'],
        parallel: false,
        inputs: ['sources', 'preliminary_screening'],
      },
    ],
  },

  // ③ 综合分析
  {
    id: 'investment_analysis',
    title: '综合投资分析',
    desc: '跨维度交叉验证，形成综合投资价值分析报告',
    category: 'analysis',
    icon: 'LineChart',
    agentIds: ['investment_analyst'],
    steps: [
      {
        type: 'agents',
        agents: ['investment_analyst'],
        parallel: false,
        inputs: [
          'sources', 'preliminary_screening',
          'tech_savvy_master', 'business_analyst', 'market_researcher',
          'legal_expert', 'financial_analyst',
        ],
      },
    ],
  },

  // ④ 反对派质疑
  {
    id: 'devils_advocate',
    title: '反对派质疑',
    desc: 'Failure-First 失败路径推演，挑战核心投资假设',
    category: 'analysis',
    icon: 'ShieldAlert',
    agentIds: ['devils_advocate'],
    steps: [
      {
        type: 'agents',
        agents: ['devils_advocate'],
        parallel: false,
        inputs: [
          'sources', 'preliminary_screening',
          'tech_savvy_master', 'business_analyst', 'market_researcher',
          'legal_expert', 'financial_analyst', 'investment_analyst',
        ],
      },
    ],
  },

  // ⑤ 投委会决策
  {
    id: 'ic_decision',
    title: '投委会研讨',
    desc: '投委会现场讨论（多方交锋）+ 主席出具《投资分析与建议书》',
    category: 'analysis',
    icon: 'Gavel',
    agentIds: ['investment_analyst', 'devils_advocate', 'financial_analyst', 'market_researcher', 'investment_manager'],
    steps: [
      {
        type: 'meeting',
        agents: ['investment_analyst', 'market_researcher', 'financial_analyst', 'devils_advocate'],
        topic: '本项目的关键亮点、核心顾虑与推进条件是什么？请各位结合尽调结论陈述判断、倾向与前提，并相互交锋（提供分析建议，不替投资人裁决投/不投）',
        inputs: [
          'sources', 'preliminary_screening',
          'tech_savvy_master', 'business_analyst', 'market_researcher',
          'legal_expert', 'financial_analyst',
          'investment_analyst', 'devils_advocate',
        ],
      },
      {
        type: 'agents',
        agents: ['investment_manager'],
        parallel: false,
        inputs: [
          'sources', 'preliminary_screening',
          'tech_savvy_master', 'business_analyst', 'market_researcher',
          'legal_expert', 'financial_analyst',
          'investment_analyst', 'devils_advocate',
        ],
      },
    ],
  },

  // ⑥ 生成投资待办事项 Next Action Memo（AI 二次综合 → memo 文档，进产出物筐，可在 DocView 导出）
  {
    id: 'gen_memo',
    title: '生成投资待办事项',
    desc: 'AI 综合各报告，生成可执行的《投资待办事项 · Next Action Memo》',
    category: 'document',
    icon: 'FileText',
    agentIds: ['investment_manager'],
    steps: [{ type: 'synthesize', kind: 'memo', agent: 'investment_manager' }],
  },

  // ⑦ 生成 IC PPT（AI 二次加工 → deck 文档）
  {
    id: 'gen_ppt',
    title: '生成 IC PPT',
    desc: 'AI 综合信息，生成投委会路演演示文稿',
    category: 'document',
    icon: 'Presentation',
    agentIds: ['investment_director'],
    steps: [{ type: 'synthesize', kind: 'deck', agent: 'investment_director' }],
  },

  // ⑧ 创始人访谈提纲
  {
    id: 'gen_interview',
    title: '创始人访谈提纲',
    desc: '基于初筛疑点，生成创始人访谈问题清单',
    category: 'document',
    icon: 'MessageSquareText',
    agentIds: [],
    steps: [
      {
        type: 'document',
        format: 'word',
        name: '创始人访谈提纲.docx',
        fromAgents: ['preliminary_screening'],
      },
    ],
  },

  // ⑨ 一键全流程（嵌套引用 ①→⑤→⑥）
  {
    id: 'full_analysis',
    title: '一键全流程',
    desc: '初筛 → 尽调 → 综合 → 质疑 → 投委会 → 待办事项，自动串行',
    category: 'analysis',
    icon: 'Sparkles',
    agentIds: [],
    steps: [
      { type: 'workflow', workflowId: 'preliminary_screening' },
      { type: 'workflow', workflowId: 'due_diligence' },
      { type: 'workflow', workflowId: 'investment_analysis' },
      { type: 'workflow', workflowId: 'devils_advocate' },
      { type: 'workflow', workflowId: 'ic_decision' },
      { type: 'workflow', workflowId: 'gen_memo' },
    ],
  },
];

export const WORKFLOW_DEF_MAP: Record<string, WorkflowDef> = Object.fromEntries(
  WORKFLOW_DEFS.map((w) => [w.id, w]),
);

// 向后兼容：旧代码引用 WORKFLOW_MAP / WORKFLOWS
export const WORKFLOW_MAP = WORKFLOW_DEF_MAP;
export const WORKFLOWS = WORKFLOW_DEFS;

// ─── 固定流程「阶段」状态机 ──────────────────────────────────────────────────
// 项目右侧固定流程 = 一串有序阶段。状态机只有「一个游标」projects.currentStage，
// 由用户点「进入下一步」前进、点「回到此阶段」后退；AI 永远不动游标（结构上无法跳阶段）。
// 体验完全统一：除背景调查外，每个阶段 = 一张计划卡 → 执行 → 一份报告（无例外）。
// 尽调拆成 5 个独立节点（技术/业务/市场/法务/财务），用户逐节点推进，各自一张计划卡。

/** 尽调合并阶段的一个子步骤（技术/业务/市场/法务/财务，各出一份 deep research 报告） */
export interface PipelineSubstepDef {
  id: string;
  title: string;
  agentId: AgentId;
}

export interface PipelineStageDef {
  id: string;
  title: string;
  /** 主笔专家；存在即为「deep research 报告阶段」（背景调查、尽调合并阶段无单一专家） */
  agentId?: AgentId;
  /** 产物类型，区分同一专家的不同产物（投委会=report，备忘录=memo） */
  kind?: 'report' | 'memo';
  /** 尽调合并阶段：UI 一行、执行时顺序跑多份报告。存在即为「多专家合并阶段」 */
  substeps?: PipelineSubstepDef[];
}

export const PIPELINE_STAGES: PipelineStageDef[] = [
  { id: 'background_check', title: '背景调查' },
  { id: 'preliminary_screening', title: '初筛分析', agentId: 'preliminary_screening' },
  {
    id: 'due_diligence',
    title: '深度尽调',
    substeps: [
      { id: 'dd_tech', title: '技术尽调', agentId: 'tech_savvy_master' },
      { id: 'dd_business', title: '业务尽调', agentId: 'business_analyst' },
      { id: 'dd_market', title: '市场尽调', agentId: 'market_researcher' },
      { id: 'dd_legal', title: '法务尽调', agentId: 'legal_expert' },
      { id: 'dd_financial', title: '财务尽调', agentId: 'financial_analyst' },
    ],
  },
  { id: 'investment_analysis', title: '综合投资分析', agentId: 'investment_analyst' },
  { id: 'devils_advocate', title: '反对派质疑', agentId: 'devils_advocate' },
  { id: 'ic_decision', title: '投委会研判', agentId: 'investment_manager', kind: 'report' },
  { id: 'gen_memo', title: '投资待办事项', agentId: 'investment_manager', kind: 'memo' },
];

/** 尽调合并阶段 id */
export const DUE_DILIGENCE_STAGE_ID = 'due_diligence';

/** 尽调合并阶段的 5 个子步骤（技术/业务/市场/法务/财务） */
export const DUE_DILIGENCE_SUBSTEPS: PipelineSubstepDef[] =
  PIPELINE_STAGES.find((s) => s.id === DUE_DILIGENCE_STAGE_ID)?.substeps ?? [];

export function isDueDiligenceStage(id: string): boolean {
  return id === DUE_DILIGENCE_STAGE_ID;
}

/** 旧阶段 id（1.x 把尽调拆成 5 段）→ 合并后的 due_diligence，保证试用用户老项目游标不错乱 */
const LEGACY_DD_STAGE_IDS = new Set(['dd_tech', 'dd_business', 'dd_market', 'dd_legal', 'dd_financial']);

/** 归一化游标：缺省=background_check；旧 dd_* → due_diligence */
export function normalizeStageId(id?: string | null): string {
  if (!id) return 'background_check';
  return LEGACY_DD_STAGE_IDS.has(id) ? DUE_DILIGENCE_STAGE_ID : id;
}

export const PIPELINE_STAGE_IDS: string[] = PIPELINE_STAGES.map((s) => s.id);
export const PIPELINE_STAGE_MAP: Record<string, PipelineStageDef> = Object.fromEntries(
  PIPELINE_STAGES.map((s) => [s.id, s]),
);

/** 尽调 5 专家（部分旧逻辑/迁移用） */
export const DUE_DILIGENCE_AGENT_IDS: AgentId[] = [
  'tech_savvy_master', 'business_analyst', 'market_researcher', 'legal_expert', 'financial_analyst',
];

/** deep research 报告阶段 → 主笔专家（背景调查除外的全部阶段） */
export const DEEP_RESEARCH_STAGE_AGENT: Record<string, AgentId> = Object.fromEntries(
  PIPELINE_STAGES.filter((s) => s.agentId).map((s) => [s.id, s.agentId as AgentId]),
);

export function isPipelineStage(id: string): boolean {
  return id in PIPELINE_STAGE_MAP;
}
export function isDeepResearchStage(id: string): boolean {
  return id in DEEP_RESEARCH_STAGE_AGENT;
}

/** 游标所在阶段的序号；非法返回 -1 */
export function stageIndex(id: string): number {
  return PIPELINE_STAGE_IDS.indexOf(id);
}

/** 下一阶段 id；已是最后一步返回 null */
export function nextStageId(id: string): string | null {
  const i = stageIndex(id);
  return i >= 0 && i < PIPELINE_STAGE_IDS.length - 1 ? PIPELINE_STAGE_IDS[i + 1] : null;
}

/** 阶段标题 */
export function stageTitle(id: string): string {
  return PIPELINE_STAGE_MAP[id]?.title ?? WORKFLOW_DEF_MAP[id]?.title ?? id;
}
