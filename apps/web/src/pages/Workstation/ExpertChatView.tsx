/**
 * 专家会话视图（Tab 内容）：
 *  - 该专家的私聊全量 + 他在团队群聊里的发言（团队来源打「团队」标签），按时间合并；
 *  - 他产出的报告卡（团队/私聊）也混入时间线，可点开；
 *  - 归属本专家私聊的研究计划卡在此渲染（团队发起的归综合对话 Tab）。
 * 纯视图层合并，不复制数据、不改后端。
 */
import { useEffect, useMemo, useRef } from 'react';
import { Sparkles } from 'lucide-react';
import { AGENTS, parseConversationId, type AgentId, type Report } from '@ainvestor/shared';
import { useWorkstationStore } from '@/store/workstationStore';
import { STATUS_META } from '@/lib/agentStatus';
import { agentAvatar } from '@/lib/avatar';
import { useT } from '@/i18n';
import { MessageBubble } from './ChatView';
import { AgentWorkCard } from './AgentWorkCard';
import { ResearchInlineCard } from './ResearchModal';

type Item =
  | { kind: 'msg'; id: string; sortKey: string; fromTeam: boolean; msg: import('@ainvestor/shared').ChatMessage }
  | { kind: 'card'; id: string; sortKey: string; card: import('@/store/workstationStore').AgentCard };

export function ExpertChatView({ agentId, onOpenReport }: { agentId: AgentId; onOpenReport: (r: Report) => void }) {
  const t = useT();
  const agent = AGENTS[agentId];
  const rt = useWorkstationStore((s) => s.agentRuntimes[agentId]);
  const privateChats = useWorkstationStore((s) => s.privateChats);
  const teamChat = useWorkstationStore((s) => s.teamChat);
  const agentCards = useWorkstationStore((s) => s.agentCards);
  const projectId = useWorkstationStore((s) => s.projectId);
  const researchConv = useWorkstationStore((s) => s.research.conversationId);
  const researchPhase = useWorkstationStore((s) => s.research.phase);
  const researchThinkingLen = useWorkstationStore((s) => s.research.thinking.length);
  const meta = STATUS_META[rt?.status ?? 'idle'];
  const scrollRef = useRef<HTMLDivElement>(null);

  // 私聊全量 + 团队里该专家的发言 + 该专家的报告卡，按时间合并
  const items = useMemo<Item[]>(() => {
    const msgs: Item[] = [
      ...(privateChats[agentId] ?? []).map((m) => ({ kind: 'msg' as const, id: m.id, sortKey: m.createdAt, fromTeam: false, msg: m })),
      ...teamChat
        .filter((m) => m.authorType === 'agent' && m.agentId === agentId)
        .map((m) => ({ kind: 'msg' as const, id: m.id, sortKey: m.createdAt, fromTeam: true, msg: m })),
    ];
    const cards: Item[] = agentCards
      .filter((c) => c.agentId === agentId)
      .map((c) => ({ kind: 'card' as const, id: c.key, sortKey: c.startedAt, card: c }));
    return [...msgs, ...cards].sort((a, b) => a.sortKey.localeCompare(b.sortKey));
  }, [privateChats, teamChat, agentCards, agentId]);

  // 研究卡是否属于本专家私聊（团队发起的不在此显示）
  const researchBelongsHere =
    researchPhase !== 'idle' &&
    !!researchConv &&
    (() => {
      const c = parseConversationId(projectId ?? '', researchConv);
      return c.kind === 'private' && c.agentId === agentId;
    })();

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [items.length, researchBelongsHere, researchThinkingLen]);

  if (!agent) return null;

  return (
    <div className="flex h-full flex-col">
      {/* 头部：头像 + 昵称/职位 + 状态 */}
      <div className="flex items-center gap-2.5 border-b border-black/5 px-6 py-2.5 dark:border-white/10">
        <img src={agentAvatar(agent.avatarSeed)} className="h-8 w-8 flex-shrink-0 rounded-full object-contain ring-1 ring-black/5" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-[13px] font-black text-[var(--ios26-text)]">{t('agent.' + agentId)}</span>
            <span className={`h-1.5 w-1.5 flex-shrink-0 rounded-full ${meta.dot} ${meta.active ? 'animate-pulse' : ''}`} />
          </div>
          <p className="truncate text-[11px] text-[var(--ios26-muted)]">{t('agent.' + agentId)} · {t(meta.label)}</p>
        </div>
      </div>

      {/* 消息 + 报告卡 + 研究卡 */}
      <div ref={scrollRef} className="h-full flex-1 space-y-4 overflow-y-auto custom-scrollbar p-6">
        {items.length === 0 && !researchBelongsHere ? (
          <div className="flex h-full flex-col items-center justify-center text-center text-neutral-400">
            <Sparkles size={24} className="mb-2 text-neutral-300 dark:text-neutral-600" />
            <p className="text-sm font-medium">{t('chat.conversationWith', { name: t('agent.' + agentId) })}</p>
            <p className="mt-1 text-xs">{t('chat.privateHint')}</p>
          </div>
        ) : (
          <>
            {items.map((item) =>
              item.kind === 'msg' ? (
                <MessageBubble key={item.id} msg={item.msg} tag={item.fromTeam ? t('chat.tagTeam') : undefined} />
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
            {researchBelongsHere && <ResearchInlineCard />}
          </>
        )}
      </div>
    </div>
  );
}
