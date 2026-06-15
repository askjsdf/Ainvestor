/** 专家私聊侧滑面板：紧凑头部 + 私聊消息（独立上下文）+ 输入框 */
import { useRef, useEffect } from 'react';
import { X, User, Sparkles } from 'lucide-react';
import { AGENTS, type AgentId } from '@ainvestor/shared';
import { useWorkstationStore } from '@/store/workstationStore';
import { STATUS_META } from '@/lib/agentStatus';
import { agentAvatar } from '@/lib/avatar';
import { Markdown } from '@/components/Markdown';
import { ChatComposer } from './ChatComposer';

export function AgentInspector({ agentId }: { agentId: AgentId }) {
  const agent = AGENTS[agentId];
  const rt = useWorkstationStore((s) => s.agentRuntimes[agentId]);
  const privateChats = useWorkstationStore((s) => s.privateChats);
  const sendPrivateMessage = useWorkstationStore((s) => s.sendPrivateMessage);
  const close = useWorkstationStore((s) => s.setFocusedAgent);
  const meta = STATUS_META[rt?.status ?? 'idle'];
  const scrollRef = useRef<HTMLDivElement>(null);

  const agentChat = privateChats[agentId] ?? [];

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [agentChat.length]);

  return (
    <div className="ios26-sidebar absolute right-0 top-0 z-20 flex h-full w-[21rem] flex-col rounded-l-[22px] border-y-0 border-r-0">
      {/* 紧凑头部：头像 + 昵称/职位 + 状态 + 关闭 */}
      <div className="flex items-center gap-2.5 border-b border-black/5 px-3.5 py-2.5 dark:border-white/10">
        <img
          src={agentAvatar(agent.avatarSeed)}
          className="h-9 w-9 flex-shrink-0 rounded-full object-contain ring-1 ring-black/5"
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-[13px] font-black text-[var(--ios26-text)]">{agent.nickname}</span>
            <span className={`h-1.5 w-1.5 flex-shrink-0 rounded-full ${meta.dot} ${meta.active ? 'animate-pulse' : ''}`} />
          </div>
          <p className="truncate text-[11px] text-[var(--ios26-muted)]">{agent.roleCh.split('（')[0]} · {meta.label}</p>
        </div>
        <button onClick={() => close(null)} className="ios26-icon-button rounded-[10px] p-1" title="关闭">
          <X size={16} />
        </button>
      </div>

      {/* 私聊消息 */}
      <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto custom-scrollbar p-4">
        {agentChat.length === 0 ? (
          <div className="py-8 text-center text-[11px] text-[var(--ios26-muted)]">
            <Sparkles className="mx-auto mb-2 text-neutral-300 dark:text-neutral-600" size={20} />
            <p>开始与 {agent.nickname} 私聊吧</p>
            <p className="mt-1 text-[10px]">私聊内容独立，不进入团队群聊</p>
          </div>
        ) : (
          agentChat.map((msg) =>
            msg.authorType === 'user' ? (
              <div key={msg.id} className="flex justify-end">
                <div className="flex items-start gap-2">
                  <div className="max-w-[220px] rounded-[15px] rounded-tr-[5px] bg-black px-3 py-2 text-xs leading-relaxed text-white dark:bg-white dark:text-black">
                    {msg.content}
                  </div>
                  <div className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-[9px] bg-neutral-200 dark:bg-white/10">
                    <User size={12} className="text-neutral-500 dark:text-neutral-300" />
                  </div>
                </div>
              </div>
            ) : (
              <div key={msg.id} className="flex justify-start">
                <div className="flex items-start gap-2">
                  <img src={agentAvatar(agent.avatarSeed)} className="h-6 w-6 flex-shrink-0 rounded-full" />
                  <div className="ios26-card-subtle max-w-[230px] rounded-[15px] rounded-tl-[5px] px-3 py-2 text-xs leading-relaxed">
                    <Markdown content={msg.content} />
                    {msg.streaming && (
                      <span className="ml-0.5 inline-block h-2.5 w-1.5 animate-pulse bg-black align-middle dark:bg-white" />
                    )}
                  </div>
                </div>
              </div>
            ),
          )
        )}
      </div>

      {/* 输入 */}
      <div className="ios26-card-subtle border-t border-black/5 px-4 py-3 dark:border-white/10">
        <ChatComposer
          compact
          placeholder={`问 ${agent.nickname} 点什么...`}
          onSend={(text, _mentions, refs) => void sendPrivateMessage(agentId, text, refs)}
        />
      </div>
    </div>
  );
}
