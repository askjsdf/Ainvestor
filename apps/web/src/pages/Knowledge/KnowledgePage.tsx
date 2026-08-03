import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { Loader2, Search, BookOpen, Info, FileText, Share2, List } from 'lucide-react';
import { AGENTS } from '@ainvestor/shared';
import { client } from '@/services';
import type { KbData, KbNote } from '@/services/client';
import { Markdown } from '@/components/Markdown';
import { useUiStore } from '@/store/uiStore';
import { useT } from '@/i18n';

const KbGraph = lazy(() => import('./KbGraph'));

/** vault agent_id → 我们的 AgentId（用于显示专家头像；无匹配则不显示） */
const AGENT_ID_MAP: Record<string, string> = {
  investment_director_yc: 'investment_director',
  screening_ycombinator: 'preliminary_screening',
  tech_karpathy_musk: 'tech_savvy_master',
  business_a16z_enterprise: 'business_analyst',
  market_a16z: 'market_researcher',
  legal_nvca: 'legal_expert',
  finance_bessemer: 'financial_analyst',
  redteam_benchmark: 'devils_advocate',
};

export function KnowledgePage() {
  const t = useT();
  const dark = useUiStore((s) => s.theme === 'dark');
  const [data, setData] = useState<KbData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [cat, setCat] = useState<string>('all');
  const [q, setQ] = useState('');
  const [sel, setSel] = useState<KbNote | null>(null);
  const [view, setView] = useState<'graph' | 'reader'>('graph');
  const [showSources, setShowSources] = useState(false);

  useEffect(() => {
    let alive = true;
    client
      .getKnowledgeBase()
      .then((d) => alive && setData(d))
      .catch(() => alive && setError(t('kb.loadFailed')))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, []);

  const openNote = (n: KbNote) => { setSel(n); setView('reader'); };

  const listNotes = useMemo(() => {
    if (!data) return [];
    const kw = q.trim().toLowerCase();
    return data.notes.filter(
      (n) =>
        (cat === 'all' || n.category === cat) &&
        (!kw || n.title.toLowerCase().includes(kw) || n.body.toLowerCase().includes(kw)),
    );
  }, [data, cat, q]);

  // 图谱节点：默认排除"来源"叶子节点（可开关）
  const graphNotes = useMemo(
    () => (data ? data.notes.filter((n) => showSources || n.category !== 'sources') : []),
    [data, showSources],
  );

  if (loading) return <Centered><Loader2 className="animate-spin" /></Centered>;
  if (error || !data) return <Centered><span className="text-sm text-neutral-400">{error || t('kb.noData')}</span></Centered>;

  return (
    <div className="mx-auto flex h-full max-w-6xl gap-3 px-5 py-4">
      {/* 左：分类 + 搜索 + 列表 */}
      <div className="ios26-sidebar flex w-64 flex-shrink-0 flex-col rounded-[14px]">
        <div className="border-b border-black/5 px-3 py-3 dark:border-white/10">
          <div className="mb-2 flex items-center gap-2">
            <BookOpen size={16} className="text-[var(--ios26-text)]" />
            <span className="text-[15px] font-black text-[var(--ios26-text)]">{t('kb.title')}</span>
          </div>
          <div className="ios26-input flex items-center rounded-[10px] px-2.5">
            <Search size={14} className="text-neutral-400" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t('kb.searchPlaceholder')}
              className="w-full bg-transparent px-2 py-1.5 text-xs font-medium outline-none placeholder:text-neutral-400"
            />
          </div>
          <div className="mt-2 flex flex-wrap gap-1">
            <CatChip active={cat === 'all'} onClick={() => setCat('all')} label={t('kb.all')} count={data.notes.length} />
            {data.categories.map((c) => (
              <CatChip key={c.key} active={cat === c.key} onClick={() => setCat(c.key)} label={c.label} count={c.count} />
            ))}
          </div>
        </div>
        <div className="custom-scrollbar flex-1 overflow-y-auto p-2">
          {listNotes.map((n) => (
            <button
              key={n.id}
              onClick={() => openNote(n)}
              className={`flex w-full items-start gap-2 rounded-[10px] px-2.5 py-2 text-left transition-colors ${
                sel?.id === n.id ? 'bg-black/[0.06] dark:bg-white/10' : 'hover:bg-black/[0.03] dark:hover:bg-white/6'
              }`}
            >
              <FileText size={13} className="mt-0.5 flex-shrink-0 text-neutral-400" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-bold text-[var(--ios26-text)]">{n.title}</p>
                <p className="truncate text-[10px] text-neutral-400">{n.categoryLabel}</p>
              </div>
            </button>
          ))}
          {listNotes.length === 0 && <div className="py-8 text-center text-xs text-neutral-400">{t('kb.noMatch')}</div>}
        </div>
      </div>

      {/* 右：图谱 / 阅读 */}
      <div className="ios26-card-subtle flex min-w-0 flex-1 flex-col rounded-[14px]">
        {/* 头：切换 + 提示 */}
        <div className="flex items-center gap-3 border-b border-black/5 px-4 py-2 dark:border-white/10">
          <div className="ios26-segment flex gap-0.5 rounded-[10px] p-0.5">
            <SegBtn active={view === 'graph'} onClick={() => setView('graph')} icon={Share2} label={t('kb.graph')} />
            <SegBtn active={view === 'reader'} onClick={() => setView('reader')} icon={List} label={t('kb.reader')} />
          </div>
          {view === 'graph' && (
            <label className="ml-auto flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-neutral-500">
              <input type="checkbox" checked={showSources} onChange={(e) => setShowSources(e.target.checked)} />
              {t('kb.includeSources')}
            </label>
          )}
          <div className={`flex items-center gap-1.5 text-[11px] text-neutral-400 ${view === 'graph' ? '' : 'ml-auto'}`}>
            <Info size={12} /> {t('kb.hint')}
          </div>
        </div>

        {/* 体 */}
        <div className="relative min-h-0 flex-1">
          {view === 'graph' ? (
            <Suspense fallback={<Centered><Loader2 className="animate-spin text-neutral-400" /></Centered>}>
              <KbGraph notes={graphNotes} links={data.links} query={q} dark={dark} onSelect={(id) => {
                const n = data.notes.find((x) => x.id === id);
                if (n) openNote(n);
              }} />
            </Suspense>
          ) : sel ? (
            <div className="custom-scrollbar h-full overflow-y-auto px-6 py-5">
              <NoteHeader note={sel} />
              <div className="prose-sm mt-4"><Markdown content={sel.body} /></div>
            </div>
          ) : (
            <Centered><span className="text-sm text-neutral-400">{t('kb.selectPrompt')}</span></Centered>
          )}
        </div>
      </div>
    </div>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="flex h-full items-center justify-center">{children}</div>;
}

function SegBtn({ active, onClick, icon: Icon, label }: { active: boolean; onClick: () => void; icon: typeof Share2; label: string }) {
  return (
    <button
      onClick={onClick}
      className={`flex items-center gap-1.5 rounded-[8px] px-2.5 py-1 text-[12px] font-bold transition-all ${
        active ? 'ios26-segment-active' : 'text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100'
      }`}
    >
      <Icon size={13} /> {label}
    </button>
  );
}

function CatChip({ active, onClick, label, count }: { active: boolean; onClick: () => void; label: string; count: number }) {
  return (
    <button
      onClick={onClick}
      className={`rounded-[8px] px-2 py-1 text-[11px] font-bold transition-all ${
        active ? 'bg-black text-white dark:bg-white dark:text-black' : 'ios26-chip text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100'
      }`}
    >
      {label} {count}
    </button>
  );
}

function NoteHeader({ note }: { note: KbNote }) {
  const mappedAgent = note.agentId ? AGENT_ID_MAP[note.agentId] : undefined;
  const agent = mappedAgent ? AGENTS[mappedAgent as keyof typeof AGENTS] : undefined;
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-1.5">
        <span className="ios26-chip rounded-[8px] px-2 py-0.5 text-[10px] font-bold text-neutral-500">{note.categoryLabel}</span>
        {agent && (
          <span className="ios26-chip flex items-center gap-1 rounded-[8px] px-2 py-0.5 text-[10px] font-bold text-neutral-600 dark:text-neutral-300">
            {agent.nickname}
          </span>
        )}
        {note.tags.filter((t) => t !== 'ainvestor').slice(0, 4).map((t) => (
          <span key={t} className="rounded-[8px] bg-black/[0.05] px-2 py-0.5 text-[10px] font-medium text-neutral-500 dark:bg-white/10 dark:text-neutral-300">
            #{t}
          </span>
        ))}
      </div>
      <h1 className="text-[22px] font-black leading-tight text-[var(--ios26-text)]">{note.title}</h1>
    </div>
  );
}
