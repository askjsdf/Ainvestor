import { useEffect, useMemo, useRef } from 'react';
import { Sparkles } from 'lucide-react';
import { AGENTS, parseConversationId, type ChatMessage, type Report } from '@ainvestor/shared';
import { useWorkstationStore, type AgentCard } from '@/store/workstationStore';
import { useAppStore } from '@/store/appStore';
import { AgentWorkCard } from './AgentWorkCard';
import { ResearchInlineCard, DueDiligenceInlineCard } from './ResearchModal';
import { agentAvatar, userAvatar } from '@/lib/avatar';
import { Markdown } from '@/components/Markdown';
import { useT } from '@/i18n';

interface MessageBubbleProps {
  msg: ChatMessage;
  /** 可选小标签（如专家 Tab 里标注「团队」来源） */
  tag?: string;
}

export function MessageBubble({ msg, tag }: MessageBubbleProps) {
  const t = useT();
  const user = useAppStore((s) => s.user);
  if (msg.authorType === 'user') {
    return (
      <div className="flex justify-end gap-2.5">
        <div className="max-w-[78%] rounded-[16px] rounded-tr-[5px] bg-black px-3.5 py-2.5 text-sm leading-relaxed text-white">
          {msg.content}
        </div>
        <img
          src={userAvatar(user?.avatar)}
          alt={user?.name ?? t('chat.me')}
          className="mt-0.5 h-7 w-7 flex-shrink-0 rounded-[10px] object-cover ring-1 ring-black/5"
        />
      </div>
    );
  }

  if (msg.authorType === 'system') {
    return (
      <div className="flex justify-center">
        <span className="ios26-chip rounded-[12px] px-3 py-1 text-[11px] font-medium">{msg.content}</span>
      </div>
    );
  }

  const agent = msg.agentId ? AGENTS[msg.agentId] : null;
  return (
    <div className="flex justify-start gap-2.5">
      {agent ? (
        <img
          src={agentAvatar(agent.avatarSeed)}
          className="mt-0.5 h-7 w-7 flex-shrink-0 rounded-full bg-white object-contain"
          style={{ boxShadow: `0 0 0 1px ${agent.color}33` }}
        />
      ) : (
        <div className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-[10px] bg-neutral-200 text-neutral-500 dark:bg-white/10 dark:text-neutral-300">
          <Sparkles size={14} />
        </div>
      )}
      <div className="max-w-[78%]">
        {agent && (
          <div className="mb-1 flex items-center gap-1.5">
            <span className="text-xs font-bold text-neutral-700 dark:text-neutral-200">
              {t('agent.' + msg.agentId)}
            </span>
            <span className="inline-flex items-center rounded-[9px] border border-black/10 px-2 py-0.5 text-[10px] font-medium text-neutral-500">
              {t('agent.' + msg.agentId)}
            </span>
            {tag && (
              <span className="inline-flex items-center rounded-[8px] bg-black/[0.06] px-1.5 py-0.5 text-[9px] font-bold text-neutral-500 dark:bg-white/10 dark:text-neutral-300">
                {tag}
              </span>
            )}
          </div>
        )}
        <div className="ios26-card-subtle rounded-[16px] rounded-tl-[5px] px-3.5 py-2.5 text-sm leading-relaxed">
          <Markdown content={msg.content} />
          {msg.streaming && (
            <span className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse bg-black/70 align-middle dark:bg-white/70" />
          )}
        </div>
      </div>
    </div>
  );
}

// ─── ChatView ─────────────────────────────────────────────────────────────────

interface Props {
  onOpenReport: (r: Report) => void;
}

type ChatItem =
  | { kind: 'message'; id: string; sortKey: string; msg: ChatMessage }
  | { kind: 'card'; id: string; sortKey: string; card: AgentCard };

export function ChatView({ onOpenReport }: Props) {
  const t = useT();
  const teamChat = useWorkstationStore((s) => s.teamChat);
  const agentCards = useWorkstationStore((s) => s.agentCards);
  const projectId = useWorkstationStore((s) => s.projectId);
  const researchConv = useWorkstationStore((s) => s.research.conversationId);
  const researchPhase = useWorkstationStore((s) => s.research.phase);
  const researchFeedLen = useWorkstationStore((s) => s.research.feed.length);
  const ddActive = useWorkstationStore((s) => s.dd.phase !== 'idle');
  const ddThinkingLen = useWorkstationStore((s) => s.dd.thinking.length);
  const scrollRef = useRef<HTMLDivElement>(null);

  // 研究卡是否属于团队会话（否则归到某专家 Tab，由 ExpertChatView 渲染）
  const researchActive =
    researchPhase !== 'idle' && (!researchConv || parseConversationId(projectId ?? '', researchConv).kind === 'team');

  const items = useMemo(() => {
    const msgs: ChatItem[] = teamChat.map((m) => ({
      kind: 'message',
      id: m.id,
      sortKey: m.createdAt,
      msg: m,
    }));
    const cards: ChatItem[] = agentCards.map((c) => ({
      kind: 'card',
      id: c.key,
      sortKey: c.startedAt,
      card: c,
    }));
    return [...msgs, ...cards].sort((a, b) => a.sortKey.localeCompare(b.sortKey));
  }, [teamChat, agentCards]);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [items.length, researchActive, researchFeedLen, ddActive, ddThinkingLen]);

  return (
    <div className="flex h-full flex-col">
      <div ref={scrollRef} className="h-full space-y-4 overflow-y-auto custom-scrollbar p-6">
        {items.length === 0 && !researchActive && !ddActive ? (
          <div className="flex h-full flex-col items-center justify-center text-center text-neutral-400">
            <Sparkles size={28} className="mb-3 text-neutral-300" />
            <p className="text-sm font-medium">{t('chat.teamReady')}</p>
            <p className="mt-1 max-w-xs text-xs">{t('chat.teamReadyHint')}</p>
          </div>
        ) : (
          <>
            {items.map((item) =>
              item.kind === 'message' ? (
                <MessageBubble key={item.id} msg={item.msg} />
              ) : (
                <AgentWorkCard
                  key={item.id}
                  agentId={item.card.agentId}
                  status={item.card.status}
                  report={item.card.report}
                  onOpenReport={onOpenReport}
                />
              ),
            )}
            {researchActive && <ResearchInlineCard />}
            <DueDiligenceInlineCard />
          </>
        )}
      </div>
    </div>
  );
}
