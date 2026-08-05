import { useState, useEffect, useRef } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ArrowLeft, Loader2, Download, History, Link2, FileText, Sparkles, StickyNote } from 'lucide-react';
import { AGENTS, type Report, type ResearchThinkingBlock } from '@ainvestor/shared';
import { RadarChart } from '@/components/RadarChart';
import { SourceChip, ThinkingBlocks } from '@/components/ResearchThinking';
import { agentAvatar } from '@/lib/avatar';
import { useWorkstationStore } from '@/store/workstationStore';
import { client } from '@/services';
import { useT } from '@/i18n';

interface Props {
  report: Report;
  onBack: () => void;
}

type Ref = { n: number; title: string; url: string; site?: string };
type InternalRef = { source?: string; page: number; excerpt: string };

/** 内部引用小胶囊（显示来源文件标签 + 页码，hover 看摘要） */
function SourceRefChip({ label, page, excerpt }: { label?: string; page?: number; excerpt?: string }) {
  const t = useT();
  return (
    <span
      title={excerpt || t('doc.bpUpload')}
      className="ios26-chip inline-flex max-w-[240px] items-center gap-1 rounded-[9px] px-2 py-1 text-[11px]"
    >
      <FileText size={12} className="flex-shrink-0 text-neutral-400" />
      <span className="truncate font-medium text-[var(--ios26-text)]">{label || 'BP'}{page ? ` p.${page}` : ''}</span>
    </span>
  );
}

/**
 * 正文渲染：按段落渲染，把每段的引用记号（外部 [n] / 内部〔BP p.N〕）从行内剥离，
 * 改为段末一排小胶囊（ChatGPT/Gemini 风格），不再每句话后面一堆括号。〔推断〕等保留。
 */
function CitedBody({ markdown, references, internalRefs }: { markdown: string; references?: Ref[]; internalRefs?: InternalRef[] }) {
  const refByN = new Map((references ?? []).map((r) => [r.n, r]));
  const intByKey = new Map((internalRefs ?? []).map((r) => [`${r.source ?? ''}|${r.page}`, r]));
  const blocks = markdown.split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
  return (
    <>
      {blocks.map((block, bi) => {
        const extNums = [...new Set([...block.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1])))].filter((n) => refByN.has(n));
        // 内部引用：〔文件标签 p.N〕/〔文件标签〕（多文件精确溯源）；排除〔推断〕与纯数字（外部编号）
        const intCites: { label: string; page: number }[] = [];
        const seen = new Set<string>();
        const addCite = (raw: string, page: number) => {
          const label = raw.trim();
          if (!label || label === '推断' || /^\d+$/.test(label)) return;
          const k = `${label}|${page}`;
          if (!seen.has(k)) { seen.add(k); intCites.push({ label, page }); }
        };
        for (const m of block.matchAll(/〔\s*([^〕]+?)\s*p\.?\s*(\d+)\s*〕/g)) addCite(m[1], Number(m[2]));
        for (const m of block.matchAll(/〔\s*([^〕]+?)\s*〕/g)) { if (/p\.?\s*\d+\s*$/.test(m[1].trim())) continue; addCite(m[1], 0); }
        const text = block
          .replace(/\[\d+\]/g, '')
          // 剥离内部引用记号，但保留〔推断〕
          .replace(/〔\s*([^〕]+?)\s*〕/g, (full, inner) => (String(inner).trim() === '推断' ? full : ''))
          .replace(/[ \t]{2,}/g, ' ')
          .replace(/\s+([，。；、：！？）])/g, '$1')
          .trim();
        const hasCaps = extNums.length > 0 || intCites.length > 0;
        return (
          <div key={bi}>
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{text}</ReactMarkdown>
            {hasCaps && (
              <div className="not-prose mb-3 -mt-1.5 flex flex-wrap gap-1.5">
                {intCites.map((c) => (
                  <SourceRefChip key={`i${c.label}|${c.page}`} label={c.label} page={c.page || undefined} excerpt={intByKey.get(`${c.label}|${c.page}`)?.excerpt} />
                ))}
                {extNums.map((n) => <SourceChip key={`e${n}`} src={refByN.get(n)!} />)}
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}

/** 报告底部「参考来源」：外部搜索 / 内部资料 两个 tab */
function ReferenceTabs({ references, internalRefs }: { references?: Ref[]; internalRefs?: InternalRef[] }) {
  const ext = references ?? [];
  const int = internalRefs ?? [];
  const [tab, setTab] = useState<'ext' | 'int'>(ext.length ? 'ext' : 'int');
  const t = useT();
  if (!ext.length && !int.length) return null;
  return (
    <div className="not-prose mt-5 border-t border-dashed border-black/15 pt-3 dark:border-white/15">
      <div className="mb-2.5 flex items-center gap-2">
        <Link2 size={13} className="text-neutral-400" />
        <span className="text-[12px] font-bold text-neutral-500 dark:text-neutral-300">{t('doc.references')}</span>
        <div className="ios26-segment ml-1 flex gap-0.5 rounded-[9px] p-0.5">
          {ext.length > 0 && (
            <button onClick={() => setTab('ext')} className={`rounded-[7px] px-2 py-0.5 text-[11px] font-bold ${tab === 'ext' ? 'ios26-segment-active' : 'text-neutral-500'}`}>{t('doc.external', { n: ext.length })}</button>
          )}
          {int.length > 0 && (
            <button onClick={() => setTab('int')} className={`rounded-[7px] px-2 py-0.5 text-[11px] font-bold ${tab === 'int' ? 'ios26-segment-active' : 'text-neutral-500'}`}>{t('doc.internal', { n: int.length })}</button>
          )}
        </div>
      </div>
      {tab === 'ext' && (
        <ol className="space-y-1.5">
          {ext.map((r) => (
            <li key={r.n} className="flex items-start gap-1.5 text-[12px] leading-relaxed">
              <span className="text-neutral-400">[{r.n}]</span>
              <a href={r.url} target="_blank" rel="noopener" className="text-blue-600 hover:underline dark:text-blue-400">{r.title.slice(0, 70)}</a>
              {r.site && <span className="text-neutral-400">· {r.site}</span>}
            </li>
          ))}
        </ol>
      )}
      {tab === 'int' && (
        <ol className="space-y-2">
          {int.map((r, i) => (
            <li key={`${r.source ?? ''}|${r.page}|${i}`} className="text-[12px] leading-relaxed">
              <span className="inline-flex items-center gap-1 font-bold text-[var(--ios26-text)]"><FileText size={12} className="text-neutral-400" /> {r.source ?? 'BP'}{r.page ? ` · ${t('doc.bpPage', { n: r.page })}` : ''}</span>
              <p className="mt-0.5 text-neutral-500 dark:text-neutral-400">{r.excerpt}</p>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** 报告底部「思考过程」（可折叠，Gemini 式叙事块） */
function ThinkingTrace({ trace }: { trace?: ResearchThinkingBlock[] }) {
  const [open, setOpen] = useState(false);
  const t = useT();
  if (!trace?.length) return null;
  return (
    <div className="not-prose mt-5 border-t border-dashed border-black/15 pt-3 dark:border-white/15">
      <button onClick={() => setOpen((o) => !o)} className="flex items-center gap-1.5 text-[12px] font-bold text-neutral-500 dark:text-neutral-300">
        <Sparkles size={13} /> {t('doc.thinkingTrace', { n: trace.length })}{open ? '▾' : '▸'}
      </button>
      {open && <div className="mt-3">{<ThinkingBlocks blocks={trace} />}</div>}
    </div>
  );
}

export function DocView({ report: initial, onBack }: Props) {
  const t = useT();
  // 读 store 里的实时报告（流式会更新），回退到传入快照
  const live = useWorkstationStore((s) => s.reports.find((r) => r.id === initial.id));
  const base = live ?? initial;
  const [picked, setPicked] = useState<Report | null>(null);
  const [versions, setVersions] = useState<Report[]>([]);
  const report = picked ?? base;
  const agent = AGENTS[report.agentId];
  const streaming = report.status === 'streaming';

  // 切换产出物 / 版本 → 正文回到顶端（否则复用实例会保留上一篇的滚动位置）
  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [report.id]);

  // 拉取该逻辑文档的所有版本，供切换
  useEffect(() => {
    setPicked(null);
    if (base.lineageId) {
      client.listDocumentVersions(base.projectId, base.lineageId).then(setVersions).catch(() => setVersions([]));
    } else {
      setVersions([]);
    }
  }, [base.lineageId, base.projectId]);

  const [expOpen, setExpOpen] = useState(false);
  const onExport = (format: 'word' | 'pdf' | 'ppt') => {
    setExpOpen(false);
    void client.exportDocument(report.projectId, report.id, format);
  };

  // 划词加入笔记
  const addNoteItem = useWorkstationStore((s) => s.addNoteItem);
  const [sel, setSel] = useState<{ text: string; x: number; y: number } | null>(null);
  const [added, setAdded] = useState(false);
  const onTextMouseUp = () => {
    const s = window.getSelection();
    const text = s?.toString().trim() ?? '';
    if (text.length < 4) { setSel(null); return; }
    const rect = s!.getRangeAt(0).getBoundingClientRect();
    setSel({ text, x: rect.left + rect.width / 2, y: rect.top });
  };
  const addSelToNotes = async () => {
    if (!sel) return;
    await addNoteItem(sel.text.replace(/\s+/g, ' ').slice(0, 400), 'highlight');
    setSel(null);
    window.getSelection()?.removeAllRanges();
    setAdded(true);
    setTimeout(() => setAdded(false), 1600);
  };

  return (
    <div className="ios26-card-subtle relative flex h-full flex-col">
      {/* 文档头 */}
      <div className="flex items-center justify-between border-b border-black/5 px-5 py-3">
        <div className="flex items-center gap-2.5">
          <button onClick={onBack} className="ios26-icon-button rounded-[11px] p-1.5">
            <ArrowLeft size={16} />
          </button>
          {agent && <img src={agentAvatar(agent.avatarSeed)} className="h-7 w-7 rounded-full object-contain" />}
          <div>
            <h2 className="text-sm font-black text-[var(--ios26-text)]">{report.title}</h2>
            <p className="text-[11px] text-[var(--ios26-muted)]">
              {agent ? t('agent.' + report.agentId) : ''}
              {streaming && ` · ${t('doc.writing')}`}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {versions.length > 1 && (
            <label className="ios26-chip flex items-center gap-1 rounded-[11px] px-2 py-1.5 text-[11px] font-bold" title={t('doc.switchVersion')}>
              <History size={13} />
              <select
                value={report.id}
                onChange={(e) => setPicked(versions.find((v) => v.id === e.target.value) ?? null)}
                className="bg-transparent text-[11px] font-bold outline-none"
              >
                {[...versions].reverse().map((v) => (
                  <option key={v.id} value={v.id}>
                    v{v.version}
                    {v.isLatest ? t('doc.latestSuffix') : ''}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="relative">
            <button
              onClick={() => setExpOpen((v) => !v)}
              className="ios26-chip flex items-center gap-1 rounded-[11px] px-2.5 py-1.5 text-[11px] font-bold hover:bg-black/5"
            >
              <Download size={13} /> {t('doc.export')} ▾
            </button>
            {expOpen && (
              <div className="ios26-menu absolute right-0 top-9 z-50 w-28 overflow-hidden rounded-[12px] py-1">
                {(['word', 'pdf', 'ppt'] as const).map((f) => (
                  <button
                    key={f}
                    onClick={() => onExport(f)}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs font-semibold text-[var(--ios26-text)] hover:bg-black/[0.05] dark:hover:bg-white/10"
                  >
                    {f === 'word' ? `${t('doc.export')} Word` : f === 'pdf' ? `${t('doc.export')} PDF` : `${t('doc.export')} PPT`}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <div ref={scrollRef} className="flex-1 overflow-y-auto custom-scrollbar p-6" onMouseUp={onTextMouseUp} onScroll={() => sel && setSel(null)}>
        <div className="mx-auto max-w-2xl">
          {/* 结构化区：雷达 + 评分 + 结论 */}
          {(report.radar || report.scores || report.conclusion) && (
            <div className="ios26-card-subtle mb-6 grid gap-4 rounded-[18px] p-5 md:grid-cols-2">
              {report.radar && (
                <div className="h-44">
                  <RadarChart data={report.radar} color={agent?.color} />
                </div>
              )}
              <div className="flex flex-col justify-center">
                {report.totalScore != null && (
                  <div className="mb-2">
                    <span className="text-4xl font-black text-[var(--ios26-text)]">{report.totalScore}</span>
                    <span className="ml-1 text-sm font-semibold text-[var(--ios26-muted)]">{t('doc.scoreUnit')}</span>
                  </div>
                )}
                {report.conclusion && (
                  <p className="text-xs leading-relaxed text-[var(--ios26-text)]">{report.conclusion}</p>
                )}
              </div>
              {report.scores && (
                <div className="md:col-span-2">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="text-neutral-400">
                        <th className="pb-1.5 font-semibold">{t('doc.dimension')}</th>
                        <th className="pb-1.5 font-semibold">{t('doc.weight')}</th>
                        <th className="pb-1.5 text-right font-semibold">{t('doc.score')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.scores.map((row) => (
                        <tr key={row.dimension} className="border-t border-black/10 dark:border-white/15">
                          <td className="py-1.5 font-medium text-[var(--ios26-text)]">{row.dimension}</td>
                          <td className="py-1.5 text-[var(--ios26-muted)]">{row.weight ?? '—'}</td>
                          <td className="py-1.5 text-right font-bold text-[var(--ios26-text)]">{row.score}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* deck（演示文稿）→ 幻灯片预览 */}
          {report.kind === 'deck' && report.content?.slides?.length ? (
            <div className="space-y-4">
              {report.content.slides.map((s, i) => (
                <div key={i} className="ios26-card-subtle rounded-[14px] p-4">
                  <div className="mb-2 flex items-center gap-2">
                    <span className="flex h-6 w-6 items-center justify-center rounded-[8px] bg-black text-[11px] font-bold text-white dark:bg-white dark:text-black">{i + 1}</span>
                    <h3 className="text-sm font-black text-[var(--ios26-text)]">{s.title}</h3>
                  </div>
                  <ul className="ml-2 list-disc space-y-1 pl-4 text-xs leading-relaxed text-[var(--ios26-text)]">
                    {s.bullets.map((b, bi) => <li key={bi}>{b}</li>)}
                  </ul>
                  {s.note && <p className="mt-2 text-[11px] text-[var(--ios26-muted)]">{t('doc.note')}: {s.note}</p>}
                </div>
              ))}
            </div>
          ) : (
          /* 正文 */
          (() => {
            // 过滤掉所有的 JSON 代码块（包括各种格式）
            let cleanMarkdown = report.markdown ?? '';
            // 过滤标准 JSON 代码块
            cleanMarkdown = cleanMarkdown.replace(/```json[\s\S]*?```\s*/g, '');
            // 过滤没有 json 标记的代码块（可能是格式问题）
            cleanMarkdown = cleanMarkdown.replace(/```[\s\S]*?"type":\s*["']chart["'][\s\S]*?```\s*/g, '');

            if (streaming) {
              return (
                <div className="space-y-2">
                  {cleanMarkdown ? (
                    <pre className="whitespace-pre-wrap break-words font-sans text-sm leading-relaxed text-[var(--ios26-text)]">{cleanMarkdown}</pre>
                  ) : (
                    <div className="flex flex-col items-center gap-3 py-16 text-neutral-400">
                      <Loader2 size={28} className="animate-spin text-black" />
                      <p className="text-sm">{t('doc.writingReport')}</p>
                    </div>
                  )}
                  <div className="flex items-center gap-2 pt-1 text-xs text-neutral-700">
                    <Loader2 size={11} className="animate-spin" /> {t('doc.writing')}
                  </div>
                </div>
              );
            } else {
              return (
                <article className="prose prose-sm prose-slate dark:prose-invert max-w-none prose-headings:font-bold prose-h1:text-lg prose-h2:text-base prose-h3:text-sm prose-table:text-xs prose-th:bg-slate-50 dark:prose-th:bg-white/10 prose-td:border prose-th:border prose-td:border-slate-200 prose-th:border-slate-200 dark:prose-td:border-white/15 dark:prose-th:border-white/15 prose-td:px-2 prose-th:px-2 prose-td:py-1 prose-th:py-1">
                  <CitedBody markdown={cleanMarkdown} references={report.references} internalRefs={report.internalRefs} />
                  <ReferenceTabs references={report.references} internalRefs={report.internalRefs} />
                  <ThinkingTrace trace={report.trace} />
                </article>
              );
            }
          })()
          )}
        </div>
      </div>

      {/* 划词 → 加入笔记浮层 */}
      {sel && (
        <button
          onMouseDown={(e) => e.preventDefault()}
          onClick={addSelToNotes}
          style={{ position: 'fixed', left: sel.x, top: sel.y - 42, transform: 'translateX(-50%)', zIndex: 60 }}
          className="ios26-menu flex items-center gap-1.5 rounded-[10px] px-2.5 py-1.5 text-[12px] font-bold text-[var(--ios26-text)] shadow-lg"
        >
          <StickyNote size={13} /> {t('doc.addToNotes')}
        </button>
      )}
      {added && (
        <div className="fixed bottom-6 left-1/2 z-[60] -translate-x-1/2 rounded-[10px] bg-black px-3 py-1.5 text-xs font-bold text-white dark:bg-white dark:text-black">
          {t('doc.addedToNotes')}
        </div>
      )}
    </div>
  );
}
