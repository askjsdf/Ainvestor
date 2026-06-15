import type { AgentRuntimeStatus } from '@ainvestor/shared';

export const STATUS_META: Record<
  AgentRuntimeStatus,
  { label: string; dot: string; active: boolean }
> = {
  idle: { label: '待命', dot: 'bg-slate-300', active: false },
  thinking: { label: '思考中', dot: 'bg-black', active: true },
  analyzing: { label: '分析中', dot: 'bg-black', active: true },
  writing: { label: '撰写中', dot: 'bg-black', active: true },
  scanning: { label: '检索中', dot: 'bg-black', active: true },
  tool_calling: { label: '调用工具', dot: 'bg-violet-500', active: true },
  speaking: { label: '发言中', dot: 'bg-black', active: true },
  meeting: { label: '开会中', dot: 'bg-black', active: true },
  blocked: { label: '受阻', dot: 'bg-red-500', active: false },
  done: { label: '完成', dot: 'bg-black', active: false },
  error: { label: '出错', dot: 'bg-red-500', active: false },
};
