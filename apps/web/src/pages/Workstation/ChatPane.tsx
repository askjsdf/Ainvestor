/**
 * 聊天面板：顶部 Tab 条（综合对话 + 各专家）+ 按当前 Tab 切换内容。
 * Tab = 综合对话 + 「已参与对话」的专家 + 当前聚焦的专家。点 Tab 切换 focusedAgentId。
 */
import { useMemo } from 'react';
import { MessagesSquare } from 'lucide-react';
import { AGENT_LIST, type AgentId, type Report } from '@ainvestor/shared';
import { useWorkstationStore } from '@/store/workstationStore';
import { agentAvatar } from '@/lib/avatar';
import { ChatView } from './ChatView';
import { ExpertChatView } from './ExpertChatView';

export function ChatPane({ onOpenReport }: { onOpenReport: (r: Report) => void }) {
  const focusedAgentId = useWorkstationStore((s) => s.focusedAgentId);
  const setFocusedAgent = useWorkstationStore((s) => s.setFocusedAgent);
  const privateChats = useWorkstationStore((s) => s.privateChats);

  // 已参与对话（有私聊记录）的专家 + 当前聚焦的，按固定顺序
  const expertTabs = useMemo(() => {
    const engaged = new Set<AgentId>();
    for (const [id, msgs] of Object.entries(privateChats)) {
      if (msgs && msgs.length) engaged.add(id as AgentId);
    }
    if (focusedAgentId) engaged.add(focusedAgentId);
    return AGENT_LIST.filter((a) => a.id !== 'meeting_manager' && engaged.has(a.id));
  }, [privateChats, focusedAgentId]);

  return (
    <div className="flex h-full flex-col">
      {/* Tab 条 */}
      <div className="flex flex-shrink-0 items-center gap-1 overflow-x-auto border-b border-black/5 px-4 py-2 dark:border-white/10">
        <button
          onClick={() => setFocusedAgent(null)}
          className={`flex flex-shrink-0 items-center gap-1.5 rounded-[10px] px-2.5 py-1.5 text-[12px] font-bold transition-all ${
            focusedAgentId === null ? 'bg-black text-white dark:bg-white dark:text-black' : 'ios26-chip text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100'
          }`}
        >
          <MessagesSquare size={13} /> 综合对话
        </button>
        {expertTabs.map((a) => {
          const active = focusedAgentId === a.id;
          return (
            <button
              key={a.id}
              onClick={() => setFocusedAgent(a.id)}
              title={a.roleCh}
              className={`flex flex-shrink-0 items-center gap-1.5 rounded-[10px] py-1 pl-1 pr-2.5 text-[12px] font-bold transition-all ${
                active ? 'bg-black text-white dark:bg-white dark:text-black' : 'ios26-chip text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100'
              }`}
            >
              <img src={agentAvatar(a.avatarSeed)} className="h-5 w-5 flex-shrink-0 rounded-full object-contain" />
              {a.nickname}
            </button>
          );
        })}
      </div>

      {/* 内容 */}
      <div className="min-h-0 flex-1">
        {focusedAgentId ? <ExpertChatView agentId={focusedAgentId} onOpenReport={onOpenReport} /> : <ChatView onOpenReport={onOpenReport} />}
      </div>
    </div>
  );
}
