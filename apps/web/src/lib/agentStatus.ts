import type { AgentRuntimeStatus } from '@ainvestor/shared';

/**
 * agent 运行状态元信息。`label` 为 i18n key（`status.*`），
 * 由组件用 t(meta.label) 渲染（本模块非组件，不能用 hook）。
 */
export const STATUS_META: Record<
  AgentRuntimeStatus,
  { label: string; dot: string; active: boolean }
> = {
  idle: { label: 'status.idle', dot: 'bg-slate-300', active: false },
  thinking: { label: 'status.thinking', dot: 'bg-black', active: true },
  analyzing: { label: 'status.analyzing', dot: 'bg-black', active: true },
  writing: { label: 'status.writing', dot: 'bg-black', active: true },
  scanning: { label: 'status.scanning', dot: 'bg-black', active: true },
  tool_calling: { label: 'status.tool_calling', dot: 'bg-violet-500', active: true },
  speaking: { label: 'status.speaking', dot: 'bg-black', active: true },
  meeting: { label: 'status.meeting', dot: 'bg-black', active: true },
  blocked: { label: 'status.blocked', dot: 'bg-red-500', active: false },
  done: { label: 'status.done', dot: 'bg-black', active: false },
  error: { label: 'status.error', dot: 'bg-red-500', active: false },
};
