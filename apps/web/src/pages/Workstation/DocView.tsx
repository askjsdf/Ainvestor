import { useState, useEffect } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ArrowLeft, Loader2, Download, History } from 'lucide-react';
import { AGENTS, type Report } from '@ainvestor/shared';
import { RadarChart } from '@/components/RadarChart';
import { agentAvatar } from '@/lib/avatar';
import { useWorkstationStore } from '@/store/workstationStore';
import { client } from '@/services';

interface Props {
  report: Report;
  onBack: () => void;
}

export function DocView({ report: initial, onBack }: Props) {
  // 读 store 里的实时报告（流式会更新），回退到传入快照
  const live = useWorkstationStore((s) => s.reports.find((r) => r.id === initial.id));
  const base = live ?? initial;
  const [picked, setPicked] = useState<Report | null>(null);
  const [versions, setVersions] = useState<Report[]>([]);
  const report = picked ?? base;
  const agent = AGENTS[report.agentId];
  const streaming = report.status === 'streaming';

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

  return (
    <div className="ios26-card-subtle flex h-full flex-col">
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
              {agent ? `${agent.nickname} · ${agent.roleCh}` : ''}
              {streaming && ' · 撰写中…'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {versions.length > 1 && (
            <label className="ios26-chip flex items-center gap-1 rounded-[11px] px-2 py-1.5 text-[11px] font-bold" title="切换版本">
              <History size={13} />
              <select
                value={report.id}
                onChange={(e) => setPicked(versions.find((v) => v.id === e.target.value) ?? null)}
                className="bg-transparent text-[11px] font-bold outline-none"
              >
                {[...versions].reverse().map((v) => (
                  <option key={v.id} value={v.id}>
                    v{v.version}
                    {v.isLatest ? '（最新）' : ''}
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
              <Download size={13} /> 导出 ▾
            </button>
            {expOpen && (
              <div className="ios26-menu absolute right-0 top-9 z-50 w-28 overflow-hidden rounded-[12px] py-1">
                {(['word', 'pdf', 'ppt'] as const).map((f) => (
                  <button
                    key={f}
                    onClick={() => onExport(f)}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs font-semibold text-[var(--ios26-text)] hover:bg-black/[0.05] dark:hover:bg-white/10"
                  >
                    {f === 'word' ? '导出 Word' : f === 'pdf' ? '导出 PDF' : '导出 PPT'}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto custom-scrollbar p-6">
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
                    <span className="ml-1 text-sm font-semibold text-[var(--ios26-muted)]">分</span>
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
                        <th className="pb-1.5 font-semibold">维度</th>
                        <th className="pb-1.5 font-semibold">权重</th>
                        <th className="pb-1.5 text-right font-semibold">评分</th>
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
                  {s.note && <p className="mt-2 text-[11px] text-[var(--ios26-muted)]">备注：{s.note}</p>}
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
                      <p className="text-sm">AI 正在撰写报告，请稍候…</p>
                    </div>
                  )}
                  <div className="flex items-center gap-2 pt-1 text-xs text-neutral-700">
                    <Loader2 size={11} className="animate-spin" /> 正在撰写…
                  </div>
                </div>
              );
            } else {
              return (
                <article className="prose prose-sm prose-slate dark:prose-invert max-w-none prose-headings:font-bold prose-h1:text-lg prose-h2:text-base prose-h3:text-sm prose-table:text-xs prose-th:bg-slate-50 dark:prose-th:bg-white/10 prose-td:border prose-th:border prose-td:border-slate-200 prose-th:border-slate-200 dark:prose-td:border-white/15 dark:prose-th:border-white/15 prose-td:px-2 prose-th:px-2 prose-td:py-1 prose-th:py-1">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{cleanMarkdown}</ReactMarkdown>
                </article>
              );
            }
          })()
          )}
        </div>
      </div>
    </div>
  );
}
