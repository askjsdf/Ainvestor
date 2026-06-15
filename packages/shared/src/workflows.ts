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
    desc: '跨维度交叉验证，形成综合可投性分析报告',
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
    title: '投委会决策',
    desc: '投委会现场讨论（多方交锋）+ 主席出具投资意见书',
    category: 'analysis',
    icon: 'Gavel',
    agentIds: ['investment_analyst', 'devils_advocate', 'financial_analyst', 'market_researcher', 'investment_manager'],
    steps: [
      {
        type: 'meeting',
        agents: ['investment_analyst', 'market_researcher', 'financial_analyst', 'devils_advocate'],
        topic: '是否投资本项目？请各位结合尽调结论陈述立场并相互交锋',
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

  // ⑥ 生成投资备忘录（AI 二次综合 → memo 文档，进产出物筐，可在 DocView 导出）
  {
    id: 'gen_memo',
    title: '生成投资备忘录',
    desc: 'AI 综合各报告，生成结构化投资备忘录',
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
    desc: '初筛 → 尽调 → 综合 → 质疑 → 投委会 → 备忘录，自动串行',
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
