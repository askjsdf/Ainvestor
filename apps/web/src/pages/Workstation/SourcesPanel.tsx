import { useMemo, useRef, useState } from 'react';
import {
  FileText,
  FileSpreadsheet,
  FileAudio,
  Image as ImageIcon,
  FileType,
  Presentation,
  PanelLeftClose,
  Plus,
  Sparkles,
  UserRound,
  Download,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  Trash2,
  Users,
} from 'lucide-react';
import { client } from '@/services';
import { ACCEPT_EXT, filterAccepted } from '@/lib/upload';
import { AGENTS, AGENT_LIST, type AgentId, type ChatMessage, type Conversation, type Source, type SourceKind } from '@ainvestor/shared';
import { useWorkstationStore } from '@/store/workstationStore';
import { agentAvatar } from '@/lib/avatar';
import { SourcePreviewModal } from './SourcePreviewModal';
import { NewConversationModal } from './NewConversationModal';
import { useT } from '@/i18n';

const KIND_ICON: Record<SourceKind, { icon: typeof FileText; color: string; bg: string }> = {
  pdf: { icon: FileText, color: 'text-black', bg: 'bg-neutral-100 dark:bg-white/10' },
  doc: { icon: FileType, color: 'text-black', bg: 'bg-neutral-100 dark:bg-white/10' },
  ppt: { icon: Presentation, color: 'text-black', bg: 'bg-neutral-100 dark:bg-white/10' },
  excel: { icon: FileSpreadsheet, color: 'text-black', bg: 'bg-neutral-100 dark:bg-white/10' },
  audio: { icon: FileAudio, color: 'text-black', bg: 'bg-neutral-100 dark:bg-white/10' },
  image: { icon: ImageIcon, color: 'text-black', bg: 'bg-neutral-100 dark:bg-white/10' },
  report: { icon: Sparkles, color: 'text-black', bg: 'bg-neutral-100 dark:bg-white/10' },
};

/** 解析状态徽标：解析中(转圈) / 已解析 / 未能解析 / 不支持 */
function ParseBadge({ status }: { status?: Source['parseStatus'] }) {
  const t = useT();
  if (!status || status === 'pending') {
    return (
      <span className="inline-flex flex-shrink-0 items-center gap-0.5 whitespace-nowrap text-amber-500">
        <Loader2 size={10} className="animate-spin" /> {t('src.parsing')}
      </span>
    );
  }
  if (status === 'parsed') {
    return (
      <span className="inline-flex flex-shrink-0 items-center gap-0.5 whitespace-nowrap text-emerald-500">
        <CheckCircle2 size={10} /> {t('src.parsed')}
      </span>
    );
  }
  return (
    <span className="inline-flex flex-shrink-0 items-center gap-0.5 whitespace-nowrap text-red-400">
      <AlertTriangle size={10} /> {status === 'unsupported' ? t('src.unsupported') : t('src.failed')}
    </span>
  );
}

function SourceRow({ source, onPreview, onDelete }: { source: Source; onPreview: (s: Source) => void; onDelete: (s: Source) => void }) {
  const t = useT();
  const meta = KIND_ICON[source.kind];
  const Icon = meta.icon;
  return (
    <div
      onClick={() => onPreview(source)}
      title={t('src.preview')}
      className="group flex cursor-pointer items-center gap-2.5 border-b border-black/[0.08] px-2 py-2 last:border-b-0 transition-colors hover:bg-black/[0.03]"
    >
      <div className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-[10px] ${meta.bg}`}>
        <Icon size={15} className={meta.color} />
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs font-bold text-[var(--ios26-text)]">{source.name}</p>
        <div className="flex items-center gap-1.5 text-[10px] font-medium text-[var(--ios26-muted)]">
          <span className="truncate">
            {source.generatedByAgentId ? t('src.aiPrefix') : ''}
            {source.size} · {source.uploadedAt}
          </span>
          <ParseBadge status={source.parseStatus} />
        </div>
      </div>
      <div className="flex flex-shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
        <button
          type="button"
          title={t('src.download')}
          onClick={(e) => {
            e.stopPropagation();
            client.downloadSource(source.projectId, source.id, source.name);
          }}
          className="ios26-icon-button rounded-[9px] p-1 text-neutral-400"
        >
          <Download size={13} />
        </button>
        <button
          type="button"
          title={t('src.deleteTitle')}
          onClick={(e) => {
            e.stopPropagation();
            onDelete(source);
          }}
          className="ios26-icon-button rounded-[9px] p-1 text-neutral-400 hover:text-red-500"
        >
          <Trash2 size={13} />
        </button>
      </div>
    </div>
  );
}

type TFn = (key: string, vars?: Record<string, string | number>) => string;

function formatChatTime(value: string | undefined, t: TFn) {
  if (!value) return t('src.standby');
  const diff = Date.now() - new Date(value).getTime();
  const hour = 60 * 60 * 1000;
  const day = 24 * hour;
  if (diff < hour) return t('src.justNow');
  if (diff < day) return t('src.hoursAgo', { n: Math.max(1, Math.floor(diff / hour)) });
  return new Date(value).toLocaleDateString(undefined, { month: 'numeric', day: 'numeric' });
}

function shortText(text: string | undefined, t: TFn) {
  if (!text) return t('src.awaitTask');
  const normalized = text.replace(/\s+/g, ' ').trim();
  return normalized.length > 34 ? `${normalized.slice(0, 34)}...` : normalized;
}

/** 当前激活对话的高亮底色 */
const ACTIVE_ROW = 'bg-black/[0.06] dark:bg-white/[0.12]';

function ThreadRow({
  agentId,
  latest,
  active,
  onOpen,
}: {
  agentId: AgentId | 'user';
  latest?: ChatMessage;
  active?: boolean;
  onOpen?: () => void;
}) {
  const t = useT();
  const isUser = agentId === 'user';
  const agent = isUser ? null : AGENTS[agentId];
  const title = agent ? t('agent.' + agentId) : t('conv.teamTitle');
  const subtitle = agent ? t('conv.privateSubtitle') : t('conv.teamSubtitle');
  return (
    <button
      type="button"
      onClick={onOpen}
      className={`group flex w-full items-center gap-2.5 rounded-[10px] px-2 py-2 text-left transition-colors ${active ? ACTIVE_ROW : 'hover:bg-black/[0.03]'}`}
    >
      {agent ? (
        <img src={agentAvatar(agent.avatarSeed)} className="h-8 w-8 flex-shrink-0 rounded-full border border-black/5 object-contain" />
      ) : (
        <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-[10px] bg-neutral-100 text-neutral-500 dark:bg-white/10">
          <UserRound size={15} />
        </div>
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <p className="truncate text-xs font-bold text-[var(--ios26-text)]">
            {title}
          </p>
          <span className="flex-shrink-0 text-[10px] text-neutral-400">{formatChatTime(latest?.createdAt, t)}</span>
        </div>
        <p className="mt-0.5 truncate text-[10px] text-neutral-400">
          {subtitle} · {shortText(latest?.content, t)}
        </p>
      </div>
    </button>
  );
}

/** 自定义群聊行（用户自建对话） */
function ConvRow({
  conv,
  latest,
  active,
  onOpen,
}: {
  conv: Conversation;
  latest?: ChatMessage;
  active?: boolean;
  onOpen?: () => void;
}) {
  const t = useT();
  const members = (conv.members ?? []) as AgentId[];
  const title = conv.title?.trim() || members.map((m) => t('agent.' + m)).filter(Boolean).slice(0, 2).join('、') || t('conv.groupDefault');
  return (
    <button
      type="button"
      onClick={onOpen}
      className={`group flex w-full items-center gap-2.5 rounded-[10px] px-2 py-2 text-left transition-colors ${active ? ACTIVE_ROW : 'hover:bg-black/[0.03]'}`}
    >
      <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-[10px] bg-neutral-100 text-neutral-500 dark:bg-white/10">
        <Users size={15} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <p className="truncate text-xs font-bold text-[var(--ios26-text)]">{title}</p>
          <span className="flex-shrink-0 text-[10px] text-neutral-400">{formatChatTime(latest?.createdAt, t)}</span>
        </div>
        <p className="mt-0.5 truncate text-[10px] text-neutral-400">
          {t('conv.experts', { n: members.length })} · {shortText(latest?.content, t)}
        </p>
      </div>
    </button>
  );
}

export function SourcesPanel({
  onCollapse,
  onOpenConversation,
  notesActive,
  onOpenNotes,
  onExitNotes,
}: {
  onCollapse?: () => void;
  onOpenConversation?: () => void;
  notesActive?: boolean;
  onOpenNotes?: () => void;
  onExitNotes?: () => void;
}) {
  const t = useT();
  const sources = useWorkstationStore((s) => s.sources);
  const notes = useWorkstationStore((s) => s.notes);
  const teamChat = useWorkstationStore((s) => s.teamChat);
  const privateChats = useWorkstationStore((s) => s.privateChats);
  const customConversations = useWorkstationStore((s) => s.customConversations);
  const customChats = useWorkstationStore((s) => s.customChats);
  const activeConvId = useWorkstationStore((s) => s.activeConvId);
  const focusedAgentId = useWorkstationStore((s) => s.focusedAgentId);
  const uploadSources = useWorkstationStore((s) => s.uploadSources);
  const deleteSource = useWorkstationStore((s) => s.deleteSource);
  const setFocusedAgent = useWorkstationStore((s) => s.setFocusedAgent);
  const setActiveConversation = useWorkstationStore((s) => s.setActiveConversation);
  const fileRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<Source | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [newConvOpen, setNewConvOpen] = useState(false);

  const isTeamActive = focusedAgentId === null && activeConvId === null;

  /** 批量上传：过滤支持的扩展名，逐个上传，失败汇总提示 */
  const doUpload = async (files: File[]) => {
    const { ok, skipped } = filterAccepted(files);
    if (!ok.length) {
      if (skipped) alert(t('src.uploadUnsupported', { ext: ACCEPT_EXT }));
      return;
    }
    const failed = await uploadSources(ok);
    if (failed.length || skipped) {
      alert(
        [failed.length ? t('src.uploadFailedPart', { n: failed.length, files: failed.join('、') }) : '', skipped ? t('src.skippedPart', { n: skipped }) : '']
          .filter(Boolean)
          .join('\n'),
      );
    }
  };

  const onPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length) void doUpload(files);
    if (fileRef.current) fileRef.current.value = '';
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const files = Array.from(e.dataTransfer.files ?? []);
    if (files.length) void doUpload(files);
  };

  const onDelete = (s: Source) => {
    if (confirm(t('src.deleteConfirm', { name: s.name }))) void deleteSource(s.id);
  };

  const uploaded = sources.filter((s) => !s.generatedByAgentId);
  const generated = sources.filter((s) => s.generatedByAgentId);
  // 上传解析进度：仍在解析(pending)的份数 + 已成功解析份数，用于顶部进度提示
  const parsingCount = uploaded.filter((s) => !s.parseStatus || s.parseStatus === 'pending').length;
  const parsedCount = uploaded.filter((s) => s.parseStatus === 'parsed').length;
  const chatThreads = useMemo(() => {
    const defaults = ['investment_director', 'preliminary_screening', 'tech_savvy_master', 'market_researcher', 'financial_analyst', 'legal_expert', 'investment_manager'];
    const activeAgents = AGENT_LIST.filter((agent) => agent.id !== 'meeting_manager').filter(
      (agent) => (privateChats[agent.id]?.length ?? 0) > 0 || defaults.includes(agent.id),
    );
    const lastOf = (arr?: ChatMessage[]) => (arr && arr.length ? arr[arr.length - 1] : undefined);
    return {
      team: lastOf(teamChat),
      agents: activeAgents.map((agent) => ({ agent, latest: lastOf(privateChats[agent.id]) })),
    };
  }, [teamChat, privateChats]);

  return (
    <>
    {preview && <SourcePreviewModal source={preview} onClose={() => setPreview(null)} />}
    <div className="ios26-sidebar flex h-full w-full flex-col rounded-[14px]">
      <div className="flex max-h-[38%] min-h-[180px] flex-shrink-0 flex-col border-b border-black/5">
        <div className="flex items-center justify-between gap-2 px-3 py-3">
          {/* 资料 | 笔记 双 Tab */}
          <div className="flex min-w-0 items-center gap-0.5">
            <button
              onClick={onExitNotes}
              className={`flex shrink-0 items-center gap-1 whitespace-nowrap rounded-[10px] px-1.5 py-1 text-[15px] font-black transition-colors ${
                notesActive ? 'text-neutral-400 hover:text-neutral-600' : 'text-[var(--ios26-text)]'
              }`}
            >
              {t('src.tabSources')}
              <span className="ios26-chip rounded-[9px] px-1.5 py-0.5 text-[10px] font-bold">{sources.length}</span>
            </button>
            <button
              onClick={onOpenNotes}
              className={`relative flex shrink-0 items-center gap-1 whitespace-nowrap rounded-[10px] px-1.5 py-1 text-[15px] font-black transition-colors ${
                notesActive ? 'text-[var(--ios26-text)]' : 'text-neutral-400 hover:text-neutral-600'
              }`}
            >
              {t('src.tabNotes')}
              {notes.unseen && (
                <span className="absolute -right-0.5 top-0.5 h-2 w-2 rounded-full bg-red-500 ring-2 ring-[var(--ios26-sidebar-bg,white)]" />
              )}
            </button>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {onCollapse && (
              <button
                type="button"
                onClick={onCollapse}
                title={t('src.collapseLeft')}
                aria-label={t('src.collapseLeft')}
                className="ios26-icon-button rounded-[11px] p-1.5"
              >
                <PanelLeftClose size={14} />
              </button>
            )}
            {!notesActive && (
              <button
                onClick={() => fileRef.current?.click()}
                className="ios26-primary flex items-center gap-1 rounded-[11px] px-2 py-1.5 text-[11px] font-bold"
              >
                <Plus size={13} /> {t('src.upload')}
              </button>
            )}
          </div>
          <input ref={fileRef} type="file" multiple accept={ACCEPT_EXT} className="hidden" onChange={onPick} />
        </div>

        {notesActive ? (
          <div className="flex-1 overflow-y-auto px-3 pb-3">
            <div className="ios26-card-subtle rounded-[12px] px-3 py-2.5 text-[11px] leading-relaxed text-[var(--ios26-muted)]">
              {t('src.notesSummary', { n: notes.items.length })}
              {notes.pending.length > 0 && <> · <b className="text-red-500">{t('src.notesPending', { n: notes.pending.length })}</b></>}
              <br />{t('src.notesHint')}
            </div>
          </div>
        ) : (
        <div
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={(e) => { e.preventDefault(); setDragOver(false); }}
          onDrop={onDrop}
          className={`custom-scrollbar flex-1 overflow-y-auto px-2 pb-3 transition-colors ${dragOver ? 'rounded-[12px] bg-black/[0.04] ring-2 ring-inset ring-black/20 dark:bg-white/10 dark:ring-white/25' : ''}`}
        >
          {uploaded.length === 0 && generated.length === 0 ? (
            <label
              onClick={() => fileRef.current?.click()}
              className="ios26-card-subtle mx-2 mt-2 flex cursor-pointer flex-col items-center justify-center rounded-[14px] border-dashed py-7 text-center text-neutral-400 hover:border-black/20"
            >
              <Plus size={20} className="mb-2" />
              <span className="text-xs font-medium">{dragOver ? t('newproject.dropActive') : t('src.dropHint')}</span>
              <span className="mt-1 text-[10px] text-neutral-400">{t('src.formatsHint')}</span>
            </label>
          ) : (
            <>
              {parsingCount > 0 && (
                <div className="mx-1 mb-1.5 mt-1 rounded-[10px] bg-amber-500/10 px-2.5 py-1.5">
                  <div className="flex items-center gap-1.5 text-[10px] font-bold text-amber-600 dark:text-amber-400">
                    <Loader2 size={11} className="animate-spin" />
                    {t('src.parseProgress', { done: parsedCount, total: uploaded.length })}
                  </div>
                  <div className="mt-1 h-1 overflow-hidden rounded-full bg-amber-500/20">
                    <div
                      className="h-full rounded-full bg-amber-500 transition-all"
                      style={{ width: `${Math.round((parsedCount / Math.max(1, uploaded.length)) * 100)}%` }}
                    />
                  </div>
                </div>
              )}
              {uploaded.map((s) => (
                <SourceRow key={s.id} source={s} onPreview={setPreview} onDelete={onDelete} />
              ))}
              {generated.length > 0 && (
                <>
                  <div className="mt-3 px-2 pb-1 text-[10px] font-black uppercase tracking-wider text-neutral-400">
                    {t('src.aiReflow')}
                  </div>
                  {generated.map((s) => (
                    <SourceRow key={s.id} source={s} onPreview={setPreview} onDelete={onDelete} />
                  ))}
                </>
              )}
            </>
          )}
        </div>
        )}
      </div>

      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="text-[17px] font-black leading-6 text-[var(--ios26-text)]">{t('conv.title')}</span>
            <span className="ios26-chip rounded-[9px] px-1.5 py-0.5 text-[10px] font-bold">
              {chatThreads.agents.length + customConversations.length + 1}
            </span>
          </div>
          <button
            onClick={() => setNewConvOpen(true)}
            title={t('conv.newTitle')}
            className="ios26-primary flex items-center gap-1 rounded-[11px] px-2 py-1.5 text-[11px] font-bold"
          >
            <Plus size={13} /> {t('conv.new')}
          </button>
        </div>

        <div className="custom-scrollbar min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2 pb-3">
          <ThreadRow
            agentId="user"
            latest={chatThreads.team}
            active={isTeamActive}
            onOpen={() => {
              setFocusedAgent(null);
              onOpenConversation?.();
            }}
          />

          {/* 用户自建群聊 */}
          {customConversations.map((conv) => {
            const msgs = customChats[conv.id];
            return (
              <ConvRow
                key={conv.id}
                conv={conv}
                latest={msgs && msgs.length ? msgs[msgs.length - 1] : undefined}
                active={activeConvId === conv.id}
                onOpen={() => {
                  setActiveConversation(conv.id);
                  onOpenConversation?.();
                }}
              />
            );
          })}

          {customConversations.length > 0 && (
            <div className="mx-2 my-1.5 border-t border-black/[0.06] dark:border-white/[0.08]" />
          )}

          {/* 专家私聊 */}
          {chatThreads.agents.map(({ agent, latest }) => (
            <ThreadRow
              key={agent.id}
              agentId={agent.id}
              latest={latest}
              active={activeConvId === null && focusedAgentId === agent.id}
              onOpen={() => {
                setFocusedAgent(agent.id);
                onOpenConversation?.();
              }}
            />
          ))}
        </div>
      </div>
    </div>
    {newConvOpen && <NewConversationModal onClose={() => setNewConvOpen(false)} onCreated={onOpenConversation} />}
    </>
  );
}
