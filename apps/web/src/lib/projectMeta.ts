import type { RiskLevel } from '@ainvestor/shared';

export const RISK_META: Record<RiskLevel, { label: string; color: string; bg: string }> = {
  low: { label: '低风险', color: 'text-neutral-600', bg: 'bg-neutral-100' },
  medium: { label: '中风险', color: 'text-neutral-700', bg: 'bg-neutral-100' },
  high: { label: '高风险', color: 'text-red-600', bg: 'bg-red-50' },
};
