/**
 * 项目笔记（Memory）中心视图:
 *  - 顶部「待确认更新」区:AI 阶段后提出的建议,逐条 ✓ 接受 / ✎ 改后接受 / ✗ 拒绝;
 *  - 正文:一条条 bullet,可行内改写、删除、切换「不纳入打分」;底部可新增;
 *  - 只有正文(已接受)会注入后续分析打分。用户拥有最高权限。
 */
import { useEffect, useMemo, useState } from 'react';
import { Check, Pencil, X, Trash2, Plus, StickyNote, Sparkles } from 'lucide-react';
import type { NoteItem } from '@ainvestor/shared';
import { useWorkstationStore } from '@/store/workstationStore';
import { useT } from '@/i18n';

const CATEGORY_ORDER = ['待补充', '冲突', '洞察'];

function catRank(c?: string) {
  const i = CATEGORY_ORDER.indexOf(c ?? '');
  return i < 0 ? CATEGORY_ORDER.length : i;
}

const CAT_KEYS: Record<string, string> = {
  '待补充': 'notes.catSupplement',
  '冲突': 'notes.catConflict',
  '洞察': 'notes.catInsight',
  '其它': 'notes.catOther',
};

export function NotesView() {
  const t = useT();
  const catLabel = (c: string) => (CAT_KEYS[c] ? t(CAT_KEYS[c]) : c);
  const notes = useWorkstationStore((s) => s.notes);
  const saveNotes = useWorkstationStore((s) => s.saveNotes);
  const addNoteItem = useWorkstationStore((s) => s.addNoteItem);
  const acceptNote = useWorkstationStore((s) => s.acceptNote);
  const rejectNote = useWorkstationStore((s) => s.rejectNote);
  const markNotesSeen = useWorkstationStore((s) => s.markNotesSeen);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [adding, setAdding] = useState('');
  // 待确认条目的行内编辑
  const [pendEditId, setPendEditId] = useState<string | null>(null);
  const [pendDraft, setPendDraft] = useState('');

  // 打开笔记 → 清红点
  useEffect(() => { void markNotesSeen(); }, [markNotesSeen]);

  const items = notes.items;
  const grouped = useMemo(() => {
    const sorted = [...items].sort((a, b) => catRank(a.category) - catRank(b.category));
    const out: { cat: string; list: NoteItem[] }[] = [];
    for (const it of sorted) {
      const cat = it.category || '其它';
      let g = out.find((x) => x.cat === cat);
      if (!g) { g = { cat, list: [] }; out.push(g); }
      g.list.push(it);
    }
    return out;
  }, [items]);

  const commitEdit = (id: string) => {
    const t = draft.trim();
    setEditingId(null);
    if (!t) return;
    void saveNotes(items.map((it) => (it.id === id ? { ...it, text: t } : it)));
  };
  const remove = (id: string) => void saveNotes(items.filter((it) => it.id !== id));
  const toggleExclude = (id: string) =>
    void saveNotes(items.map((it) => (it.id === id ? { ...it, excludeFromScoring: !it.excludeFromScoring } : it)));
  const add = () => {
    const t = adding.trim();
    if (!t) return;
    setAdding('');
    void addNoteItem(t, 'user');
  };

  return (
    <div className="flex h-full flex-col">
      {/* 头部 */}
      <div className="flex items-center gap-2.5 border-b border-black/5 px-6 py-3 dark:border-white/10">
        <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-[10px] bg-black/[0.06] text-neutral-600 dark:bg-white/10 dark:text-neutral-200">
          <StickyNote size={16} />
        </div>
        <div className="min-w-0">
          <div className="text-[14px] font-black text-[var(--ios26-text)]">{t('notes.title')}</div>
          <div className="text-[11px] text-[var(--ios26-muted)]">{t('notes.subtitle')}</div>
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto custom-scrollbar px-6 py-5">
        {/* 待确认更新 */}
        {notes.pending.length > 0 && (
          <div className="ios26-card rounded-[16px] border border-amber-300/40 bg-amber-50/40 p-3 dark:bg-amber-500/[0.06]">
            <div className="mb-2 flex items-center gap-1.5 text-[12px] font-black text-amber-700 dark:text-amber-400">
              <Sparkles size={13} /> {t('notes.pending', { n: notes.pending.length })}
            </div>
            <div className="space-y-1.5">
              {notes.pending.map((p) => (
                <div key={p.id} className="flex items-start gap-2 rounded-[11px] bg-white/70 px-2.5 py-2 dark:bg-white/[0.06]">
                  <span className="mt-1.5 h-1.5 w-1.5 flex-shrink-0 rounded-full bg-amber-500" />
                  {pendEditId === p.id ? (
                    <input
                      autoFocus
                      value={pendDraft}
                      onChange={(e) => setPendDraft(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') { void acceptNote(p.id, pendDraft); setPendEditId(null); } }}
                      className="ios26-command flex-1 rounded-[8px] px-2 py-1 text-[13px] outline-none"
                    />
                  ) : (
                    <span className="flex-1 text-[13px] leading-relaxed text-[var(--ios26-text)]">{p.text}</span>
                  )}
                  <div className="flex flex-shrink-0 items-center gap-0.5">
                    {pendEditId === p.id ? (
                      <button onClick={() => { void acceptNote(p.id, pendDraft); setPendEditId(null); }} title={t('notes.saveAccept')} className="rounded-[8px] bg-emerald-500 p-1 text-white"><Check size={13} /></button>
                    ) : (
                      <>
                        <button onClick={() => void acceptNote(p.id)} title={t('notes.accept')} className="ios26-icon-button rounded-[8px] p-1 text-emerald-600"><Check size={14} /></button>
                        <button onClick={() => { setPendEditId(p.id); setPendDraft(p.text); }} title={t('notes.editAccept')} className="ios26-icon-button rounded-[8px] p-1 text-neutral-500"><Pencil size={13} /></button>
                        <button onClick={() => void rejectNote(p.id)} title={t('notes.reject')} className="ios26-icon-button rounded-[8px] p-1 text-neutral-400 hover:text-red-500"><X size={14} /></button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 正文 */}
        {items.length === 0 && notes.pending.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center py-16 text-center text-neutral-400">
            <StickyNote size={26} className="mb-2 text-neutral-300 dark:text-neutral-600" />
            <p className="text-sm font-medium">{t('notes.empty')}</p>
            <p className="mt-1 max-w-xs text-xs">{t('notes.emptyHint')}</p>
          </div>
        ) : (
          grouped.map((g) => (
            <div key={g.cat}>
              <div className="mb-1.5 px-1 text-[10px] font-black uppercase tracking-wider text-neutral-400">{catLabel(g.cat)}</div>
              <div className="space-y-1">
                {g.list.map((it) => (
                  <div key={it.id} className="group flex items-start gap-2 rounded-[11px] px-2 py-1.5 hover:bg-black/[0.03] dark:hover:bg-white/[0.04]">
                    <span className={`mt-1.5 h-1.5 w-1.5 flex-shrink-0 rounded-full ${it.excludeFromScoring ? 'bg-neutral-300' : 'bg-neutral-500'}`} />
                    {editingId === it.id ? (
                      <input
                        autoFocus
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        onBlur={() => commitEdit(it.id)}
                        onKeyDown={(e) => { if (e.key === 'Enter') commitEdit(it.id); if (e.key === 'Escape') setEditingId(null); }}
                        className="ios26-command flex-1 rounded-[8px] px-2 py-1 text-[13px] outline-none"
                      />
                    ) : (
                      <button
                        onClick={() => { setEditingId(it.id); setDraft(it.text); }}
                        title={t('notes.clickEdit')}
                        className={`flex-1 text-left text-[13px] leading-relaxed ${it.excludeFromScoring ? 'text-neutral-400 line-through decoration-neutral-300' : 'text-[var(--ios26-text)]'}`}
                      >
                        {it.text}
                      </button>
                    )}
                    <div className="flex flex-shrink-0 items-center gap-0.5">
                      <button
                        onClick={() => toggleExclude(it.id)}
                        title={it.excludeFromScoring ? t('notes.excludedTip') : t('notes.excludeTip')}
                        className={`rounded-[8px] px-1.5 py-0.5 text-[10px] font-bold transition-colors ${
                          it.excludeFromScoring ? 'bg-neutral-200 text-neutral-500 dark:bg-white/10' : 'text-neutral-400 opacity-0 hover:text-neutral-700 group-hover:opacity-100'
                        }`}
                      >
                        {t('notes.exclude')}
                      </button>
                      <button onClick={() => remove(it.id)} title={t('notes.delete')} className="ios26-icon-button rounded-[8px] p-1 text-neutral-400 opacity-0 transition-opacity hover:text-red-500 group-hover:opacity-100"><Trash2 size={13} /></button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))
        )}

        {/* 新增一条 */}
        <div className="flex items-center gap-2 pt-1">
          <div className="ios26-command flex flex-1 items-center gap-2 rounded-[12px] px-3 py-1.5">
            <Plus size={14} className="flex-shrink-0 text-neutral-400" />
            <input
              value={adding}
              onChange={(e) => setAdding(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') add(); }}
              placeholder={t('notes.addPlaceholder')}
              className="flex-1 bg-transparent py-0.5 text-[13px] text-[var(--ios26-text)] outline-none placeholder:text-neutral-400"
            />
          </div>
          <button onClick={add} disabled={!adding.trim()} className="ios26-primary rounded-[11px] px-3 py-2 text-[12px] font-bold disabled:opacity-40">{t('notes.add')}</button>
        </div>
      </div>
    </div>
  );
}
