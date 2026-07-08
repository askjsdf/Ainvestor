/**
 * 11 个角色化 Agent 的静态元数据（来自 1.0 完整版班子）。
 * deskZone / seat 用于「办公室可视化」视图的角色定位。
 */

export type AgentId =
  | 'investment_director'
  | 'preliminary_screening'
  | 'tech_savvy_master'
  | 'business_analyst'
  | 'market_researcher'
  | 'legal_expert'
  | 'financial_analyst'
  | 'investment_analyst'
  | 'devils_advocate'
  | 'investment_manager'
  | 'meeting_manager';

/** 办公室分区 */
export type DeskZone = 'director' | 'screening' | 'diligence' | 'decision' | 'meeting';

export interface AgentMeta {
  id: AgentId;
  /** 中文显示名 */
  displayName: string;
  /** 小名/昵称 */
  nickname: string;
  /** 角色英文标签 */
  role: string;
  /** 角色中文 */
  roleCh: string;
  /** 一句话职责 */
  duty: string;
  /** 办公室分区 */
  zone: DeskZone;
  /** 头像 seed（确定性生成） */
  avatarSeed: string;
  /** 主题色 */
  color: string;
}

export const AGENTS: Record<AgentId, AgentMeta> = {
  investment_director: {
    id: 'investment_director',
    displayName: '投资总监（YC）',
    nickname: 'YC总监',
    role: 'Director',
    roleCh: '投资总监（YC）',
    duty: '统筹全流程，参考YC方法论协调团队、整合投资判断与任务分配',
    zone: 'director',
    avatarSeed: 'Felix',
    color: '#2563eb',
  },
  preliminary_screening: {
    id: 'preliminary_screening',
    displayName: '初筛专家（YC）',
    nickname: 'YC初筛',
    role: 'Screening',
    roleCh: '初筛专家（YC）',
    duty: '快速判断项目是否值得继续，参考YC早期筛选标准',
    zone: 'screening',
    avatarSeed: 'Nova',
    color: '#0891b2',
  },
  tech_savvy_master: {
    id: 'tech_savvy_master',
    displayName: '技术尽调专家（Karpathy）',
    nickname: '技术尽调',
    role: 'Tech',
    roleCh: '技术尽调专家（Karpathy）',
    duty: '技术真实性、AI工程化能力、可落地性与替代风险评估',
    zone: 'diligence',
    avatarSeed: 'James',
    color: '#7c3aed',
  },
  business_analyst: {
    id: 'business_analyst',
    displayName: '企业商业化专家（a16z）',
    nickname: 'a16z商业',
    role: 'Business',
    roleCh: '企业商业化专家（a16z）',
    duty: 'B2B销售路径、GTM策略、试点转合同路径分析',
    zone: 'diligence',
    avatarSeed: 'Robert',
    color: '#ea580c',
  },
  market_researcher: {
    id: 'market_researcher',
    displayName: '市场赛道专家（a16z）',
    nickname: 'a16z市场',
    role: 'Market',
    roleCh: '市场赛道专家（a16z）',
    duty: '市场结构、竞争格局、进入时机与护城河潜力',
    zone: 'diligence',
    avatarSeed: 'Aneka',
    color: '#16a34a',
  },
  legal_expert: {
    id: 'legal_expert',
    displayName: '法务风控专家（NVCA）',
    nickname: 'NVCA法务',
    role: 'Legal',
    roleCh: '法务风控专家（NVCA）',
    duty: '股权条款、IP归属、数据合规风险识别（参考NVCA标准）',
    zone: 'diligence',
    avatarSeed: 'Eliza',
    color: '#dc2626',
  },
  financial_analyst: {
    id: 'financial_analyst',
    displayName: '财务估值专家（Bessemer）',
    nickname: 'Bessemer',
    role: 'Finance',
    roleCh: '财务估值专家（Bessemer）',
    duty: '增长质量、单位经济、估值合理性（Rule of 40/X）',
    zone: 'diligence',
    avatarSeed: 'Christopher',
    color: '#ca8a04',
  },
  investment_analyst: {
    id: 'investment_analyst',
    displayName: '综合投资分析师',
    nickname: '综合分析',
    role: 'Analyst',
    roleCh: '综合投资分析师',
    duty: '跨维度交叉验证、整合各专家结论形成综合投资价值分析',
    zone: 'decision',
    avatarSeed: 'George',
    color: '#0d9488',
  },
  devils_advocate: {
    id: 'devils_advocate',
    displayName: '反对派投资人（Benchmark）',
    nickname: 'Benchmark',
    role: 'DevilsAdvocate',
    roleCh: '反对派投资人（Benchmark）',
    duty: '专门寻找不投理由、失败路径推演、挑战乐观假设',
    zone: 'decision',
    avatarSeed: 'Vortex',
    color: '#475569',
  },
  investment_manager: {
    id: 'investment_manager',
    displayName: '投委会主席',
    nickname: '投委会',
    role: 'Manager',
    roleCh: '投委会主席',
    duty: '主持投委会多视角权衡、出具《投资分析与建议书》',
    zone: 'decision',
    avatarSeed: 'Brian',
    color: '#9333ea',
  },
  meeting_manager: {
    id: 'meeting_manager',
    displayName: '会议管理专家',
    nickname: '会议管理',
    role: 'MeetingManager',
    roleCh: '会议管理专家',
    duty: '协调 Agent 间会议、记录与广播、投委会主持',
    zone: 'meeting',
    avatarSeed: 'Sasha',
    color: '#64748b',
  },
};

/** 顺序化的 Agent 列表 */
export const AGENT_LIST: AgentMeta[] = [
  AGENTS.investment_director,
  AGENTS.preliminary_screening,
  AGENTS.tech_savvy_master,
  AGENTS.business_analyst,
  AGENTS.market_researcher,
  AGENTS.legal_expert,
  AGENTS.financial_analyst,
  AGENTS.investment_analyst,
  AGENTS.devils_advocate,
  AGENTS.investment_manager,
  AGENTS.meeting_manager,
];

/** 深度尽调阶段并行工作的 5 个专家 */
export const DILIGENCE_AGENTS: AgentId[] = [
  'tech_savvy_master',
  'business_analyst',
  'market_researcher',
  'legal_expert',
  'financial_analyst',
];
