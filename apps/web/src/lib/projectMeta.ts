import type { ProjectStage, RiskLevel } from '@ainvestor/shared';

export const STAGE_META: Record<
  ProjectStage,
  { label: string; short: string; color: string; bg: string; step: number }
> = {
  bp: { label: '商业计划书', short: '待初筛', color: 'text-neutral-600', bg: 'bg-neutral-100', step: 0 },
  screening: { label: '初筛', short: '初筛中', color: 'text-neutral-800', bg: 'bg-neutral-100', step: 1 },
  interview: { label: '创始人访谈', short: '访谈中', color: 'text-neutral-800', bg: 'bg-neutral-100', step: 2 },
  due_diligence: { label: '深度尽调', short: '尽调中', color: 'text-neutral-800', bg: 'bg-neutral-100', step: 3 },
  decision: { label: '投资决策', short: '待投委', color: 'text-neutral-900', bg: 'bg-neutral-100', step: 4 },
  archived: { label: '已归档', short: '归档', color: 'text-neutral-500', bg: 'bg-neutral-100', step: 5 },
};

export const STAGE_ORDER: ProjectStage[] = [
  'bp',
  'screening',
  'interview',
  'due_diligence',
  'decision',
];

export const RISK_META: Record<RiskLevel, { label: string; color: string; bg: string }> = {
  low: { label: '低风险', color: 'text-neutral-600', bg: 'bg-neutral-100' },
  medium: { label: '中风险', color: 'text-neutral-700', bg: 'bg-neutral-100' },
  high: { label: '高风险', color: 'text-red-600', bg: 'bg-red-50' },
};
