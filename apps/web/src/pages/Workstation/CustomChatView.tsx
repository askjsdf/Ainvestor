/**
 * 自定义群聊视图（Tab 内容）：用户拉若干专家开的新对话。
 *  - 顶部：标题 + 成员头像 + 删除；
 *  - 该会话消息按时间展示；归属本会话的研究计划卡在此渲染（专家在群里可产出报告）；
 *  - 与私聊一致：产出的报告进「产出物」，不进团队办公室卡片流。
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { MessagesSquare, Trash2 } from 'lucide-react';
import { AGENTS, type AgentId } from '@ainvestor/shared';
import { useWorkstationStore } from '@/store/workstationStore';
import { agentAvatar } from '@/lib/avatar';
import { MessageBubble } from './ChatView';
import { ResearchInlineCard } from './ResearchModal';
import { useT } from '@/i18n';

export function CustomChatView({ convId }: { convId: string }) {
  const t = useT();
  const conv = useWorkstationStore((s) => s.customConversations.find((c) => c.id === convId));
  const messages = useWorkstationStore((s) => s.customChats[convId]);
  const deleteConversation = useWorkstationStore((s) => s.deleteConversation);
  const researchConv = useWorkstationStore((s) => s.research.conversationId);
  const researchPhase = useWorkstationStore((s) => s.research.phase);
  const researchThinkingLen = useWorkstationStore((s) => s.research.thinking.length);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [confirmDel, setConfirmDel] = useState(false);

  const items = useMemo(() => [...(messages ?? [])].sort((a, b) => a.createdAt.localeCompare(b.createdAt)), [messages]);
  const members = (conv?.members ?? []) as AgentId[];

  // 研究卡是否属于本会话
  const researchBelongsHere = researchPhase !== 'idle' && researchConv === convId;

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [items.length, researchBelongsHere, researchThinkingLen]);

  if (!conv) return null;
  const title =
    conv.title?.trim() ||
    members.map((m) => (AGENTS[m] ? t('agent.' + m) : undefined)).filter(Boolean).join(t('chat.nameSep')) ||
    t('chat.groupChat');

  return (
    <div className="flex h-full flex-col">
      {/* 头部：标题 + 成员头像 + 删除 */}
      <div className="flex items-center gap-2.5 border-b border-black/5 px-6 py-2.5 dark:border-white/10">
        <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-[10px] bg-black/[0.06] text-neutral-500 dark:bg-white/10 dark:text-neutral-300">
          <MessagesSquare size={15} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-black text-[var(--ios26-text)]">{title}</div>
          <div className="mt-0.5 flex items-center gap-1">
            <span className="flex -space-x-1.5">
              {members.slice(0, 6).map((m) => {
                const a = AGENTS[m];
                return a ? (
                  <img key={m} src={agentAvatar(a.avatarSeed)} title={t('agent.' + m)} className="h-4 w-4 rounded-full object-contain ring-1 ring-white dark:ring-neutral-800" />
                ) : null;
              })}
            </span>
            <span className="text-[11px] text-[var(--ios26-muted)]">{t('chat.expertCount', { n: members.length })}</span>
          </div>
        </div>
        {confirmDel ? (
          <div className="flex items-center gap-1.5 text-[11px]">
            <span className="text-[var(--ios26-muted)]">{t('chat.deleteConfirm')}</span>
            <button onClick={() => void deleteConversation(convId)} className="rounded-[8px] bg-red-500 px-2 py-1 font-bold text-white">{t('common.confirm')}</button>
            <button onClick={() => setConfirmDel(false)} className="ios26-chip rounded-[8px] px-2 py-1 font-medium text-neutral-500">{t('common.cancel')}</button>
          </div>
        ) : (
          <button onClick={() => setConfirmDel(true)} title={t('chat.deleteThis')} className="ios26-icon-button rounded-[9px] p-1.5 text-neutral-400 hover:text-red-500">
            <Trash2 size={15} />
          </button>
        )}
      </div>

      {/* 消息 + 研究卡 */}
      <div ref={scrollRef} className="h-full flex-1 space-y-4 overflow-y-auto custom-scrollbar p-6">
        {items.length === 0 && !researchBelongsHere ? (
          <div className="flex h-full flex-col items-center justify-center text-center text-neutral-400">
            <MessagesSquare size={24} className="mb-2 text-neutral-300 dark:text-neutral-600" />
            <p className="text-sm font-medium">{title}</p>
            <p className="mt-1 max-w-xs text-xs">{t('chat.groupHint')}</p>
          </div>
        ) : (
          <>
            {items.map((m) => (
              <MessageBubble key={m.id} msg={m} />
            ))}
            {researchBelongsHere && <ResearchInlineCard />}
          </>
        )}
      </div>
    </div>
  );
}
