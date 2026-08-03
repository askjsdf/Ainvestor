/**
 * 项目总览页：读 store.project.overview（背景调查产物），按统一字段结构渲染。
 * B 方案：主线截图风 + 矛盾折叠副线 + 轻量可视化；状态色走 --ov-* 令牌（明暗自适应）。
 * 支持：背景调查实时进度（进度条 + 体检矩阵渐亮 + 动作流）、模块完成即渲染、
 *       每模块「AI过程」按钮查看持久化的调研动作（调试用）。
 */
import { useMemo, useState } from 'react';
import { Loader2, ScanSearch, RotateCw, FileSearch, Activity, Search, Link2, Download, Square } from 'lucide-react';
import type { OverviewField, OverviewFieldStatus, OverviewModule, OverviewModuleKey, ProjectOverview } from '@ainvestor/shared';
import { useWorkstationStore } from '@/store/workstationStore';
import { useT } from '@/i18n';
import { client } from '@/services';

// label/字段名走 i18n：渲染时用 t('ov.mod.'+key) / t('ov.f.'+key+'.'+id)
const MODULES: { key: OverviewModuleKey; icon: string; fields: { id: string }[] }[] = [
  { key: 'positioning', icon: '🎯', fields: [
    { id: 'oneLiner' }, { id: 'sector' }, { id: 'stage' }, { id: 'location' }] },
  { key: 'team', icon: '👥', fields: [
    { id: 'members' }, { id: 'size' }, { id: 'equity' }] },
  { key: 'product', icon: '🛠️', fields: [
    { id: 'form' }, { id: 'rdStage' }, { id: 'moat' }, { id: 'ip' }] },
  { key: 'market', icon: '📈', fields: [
    { id: 'size' }, { id: 'growth' }, { id: 'customer' }, { id: 'policy' }] },
  { key: 'competition', icon: '🥊', fields: [
    { id: 'competitors' }, { id: 'diff' }, { id: 'landscape' }] },
  { key: 'businessModel', icon: '💰', fields: [
    { id: 'revenue' }, { id: 'customerType' }, { id: 'unitEcon' }] },
  { key: 'traction', icon: '📊', fields: [
    { id: 'revenueHist' }, { id: 'keyCustomers' }, { id: 'milestones' }, { id: 'scale' }] },
  { key: 'financials', icon: '🧾', fields: [
    { id: 'histFin' }, { id: 'forecast' }, { id: 'grossMargin' }] },
  { key: 'funding', icon: '🤝', fields: [
    { id: 'round' }, { id: 'use' }, { id: 'history' }] },
  { key: 'risk', icon: '🚩', fields: [{ id: 'risks' }] },
];

// label 走 i18n：渲染时用 t('ov.status.'+key)
const STATUS: Record<OverviewFieldStatus, { color: string; bg: string }> = {
  verify: { color: 'var(--ov-verify)', bg: 'var(--ov-verify-bg)' },
  conflict: { color: 'var(--ov-conflict)', bg: 'var(--ov-conflict-bg)' },
  gap: { color: 'var(--ov-gap)', bg: 'var(--ov-gap-bg)' },
  bp: { color: 'var(--ov-bp)', bg: 'var(--ov-bp-bg)' },
  ext: { color: 'var(--ov-ext)', bg: 'var(--ov-ext-bg)' },
};
const PAL = ['#16345f', '#3b82f6', '#93c5fd', '#c7d2fe'];

export function OverviewView() {
  const overview = useWorkstationStore((s) => s.project?.overview);
  const projectId = useWorkstationStore((s) => s.projectId);
  const progress = useWorkstationStore((s) => s.overviewProgress);
  const startWorkflow = useWorkstationStore((s) => s.startWorkflow);
  const retry = useWorkstationStore((s) => s.retryOverviewModule);
  const stopRun = useWorkstationStore((s) => s.stopRun);

  if (!overview || overview.status === 'idle') return <EmptyState onStart={() => startWorkflow('background_check')} />;

  const isRunning = overview.status === 'running';
  const canExport = overview.status === 'ready' || overview.status === 'partial';

  return (
    <div className="ios26-card-subtle h-full overflow-y-auto custom-scrollbar rounded-[14px]">
      <div className="mx-auto max-w-3xl p-5">
        {canExport && projectId && (
          <div className="mb-3 flex justify-end">
            <OverviewExportMenu projectId={projectId} />
          </div>
        )}
        <Hero overview={overview} isRunning={isRunning} onRegen={() => startWorkflow('background_check')} onStop={() => void stopRun()} />
        {isRunning && <ActionFeed feed={progress.feed} />}
        <Summary overview={overview} />
        {MODULES.map((m) => (
          <ModuleCard key={m.key} meta={m} block={overview.modules[m.key]} phase={progress.phase[m.key]}
            onRetry={() => retry(m.key)} />
        ))}
      </div>
    </div>
  );
}

/** 背景调查导出下拉（Word / PDF / PPT） */
function OverviewExportMenu({ projectId }: { projectId: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        className="ios26-chip flex items-center gap-1 rounded-[10px] px-2.5 py-1.5 text-[11px] font-bold"
      >
        <Download size={13} /> {t('ov.exportBgCheck')} ▾
      </button>
      {open && (
        <div className="ios26-menu absolute right-0 top-9 z-50 w-28 overflow-hidden rounded-[12px] py-1">
          {(['word', 'pdf', 'ppt'] as const).map((f) => (
            <button
              key={f}
              onClick={() => { setOpen(false); void client.exportOverview(projectId, f); }}
              className="flex w-full px-3 py-2 text-left text-xs font-semibold text-[var(--ios26-text)] hover:bg-black/[0.05] dark:hover:bg-white/10"
            >
              {t('ov.export')} {f === 'word' ? 'Word' : f === 'pdf' ? 'PDF' : 'PPT'}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------- states ----------
function EmptyState({ onStart }: { onStart: () => void }) {
  const t = useT();
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 text-center text-[var(--ios26-muted)]">
      <FileSearch size={36} className="text-[var(--ios26-faint)]" />
      <div>
        <p className="text-sm font-bold text-[var(--ios26-text)]">{t('ov.emptyTitle')}</p>
        <p className="mt-1 text-xs">{t('ov.emptyDesc')}</p>
      </div>
      <button onClick={onStart} className="ios26-primary flex items-center gap-1.5 rounded-[12px] px-4 py-2 text-xs font-bold">
        <ScanSearch size={14} /> {t('ov.startBgCheck')}
      </button>
    </div>
  );
}

// ---------- hero ----------
function val(o: ProjectOverview, mk: OverviewModuleKey, id: string): OverviewField | undefined {
  return o.modules[mk]?.fields[id];
}
function fieldText(f?: OverviewField): string {
  return (f?.bp?.value || f?.ext?.value || '').trim();
}
function moduleSeverity(block?: OverviewModule): OverviewFieldStatus | 'error' | 'running' {
  if (!block || block.status === 'running') return 'running';
  if (block.status === 'error') return 'error';
  const sts = Object.values(block.fields).map((f) => f.status);
  if (sts.includes('conflict')) return 'conflict';
  if (sts.includes('gap')) return 'gap';
  if (sts.includes('verify')) return 'verify';
  if (sts.includes('ext')) return 'ext';
  return 'bp';
}
function Hero({ overview, isRunning, onRegen, onStop }: { overview: ProjectOverview; isRunning: boolean; onRegen: () => void; onStop: () => void }) {
  const t = useT();
  const oneLiner = fieldText(val(overview, 'positioning', 'oneLiner')) || (isRunning ? t('ov.building') : t('ov.noOneLiner'));
  const done = MODULES.filter((m) => { const st = overview.modules[m.key]?.status; return st === 'ready' || st === 'error'; }).length;
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const m of Object.values(overview.modules)) for (const f of Object.values(m?.fields ?? {})) c[f.status] = (c[f.status] || 0) + 1;
    return c;
  }, [overview]);
  const total = Object.values(counts).reduce((a, b) => a + b, 0) || 1;
  const order: OverviewFieldStatus[] = ['verify', 'conflict', 'gap', 'ext', 'bp'];

  return (
    <div className="rounded-[16px] p-5" style={{ background: 'linear-gradient(135deg,#0b2447,#16345f)', color: '#fff' }}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[11px] tracking-widest opacity-60">{t('ov.overviewTag')}</div>
          <div className="mt-1.5 flex items-center gap-2 text-[15px] font-semibold leading-snug">
            {isRunning && <Loader2 size={15} className="animate-spin opacity-80" />}{oneLiner}
          </div>
        </div>
        {isRunning ? (
          <button onClick={onStop} title={t('ov.stopTitle')}
            className="flex flex-shrink-0 items-center gap-1 rounded-[10px] px-2.5 py-1.5 text-[11px] font-bold"
            style={{ background: 'rgba(239,68,68,.22)', border: '1px solid rgba(239,68,68,.4)' }}>
            <Square size={12} /> {t('ov.stop')}
          </button>
        ) : (
          <button onClick={onRegen}
            className="flex flex-shrink-0 items-center gap-1 rounded-[10px] px-2.5 py-1.5 text-[11px] font-bold"
            style={{ background: 'rgba(255,255,255,.14)', border: '1px solid rgba(255,255,255,.2)' }}>
            <RotateCw size={12} /> {t('ov.regen')}
          </button>
        )}
      </div>

      {/* 进度条（运行中） */}
      {isRunning && (
        <div className="mt-3">
          <div className="mb-1 flex justify-between text-[11px] opacity-85"><span>{t('ov.bgCheckRunning')}</span><span>{done}/{MODULES.length} {t('ov.modulesUnit')}</span></div>
          <div className="h-[6px] overflow-hidden rounded-full" style={{ background: 'rgba(255,255,255,.16)' }}>
            <div className="h-full rounded-full transition-all" style={{ width: `${(done / MODULES.length) * 100}%`, background: 'linear-gradient(90deg,#34d399,#60a5fa)' }} />
          </div>
        </div>
      )}

      {/* 体检矩阵 */}
      <div className="mt-4 flex flex-wrap gap-1.5">
        {MODULES.map((m) => {
          const sev = moduleSeverity(overview.modules[m.key]);
          const color = sev === 'error' ? 'var(--ov-conflict)' : sev === 'running' ? 'rgba(255,255,255,.35)' : STATUS[sev]?.color ?? 'var(--ov-bp)';
          return (
            <a key={m.key} href={`#ov-${m.key}`} className="flex-1 rounded-[9px] px-1 py-1.5 text-center text-[11px] font-semibold"
              style={{ minWidth: 62, background: 'rgba(255,255,255,.08)', border: '1px solid rgba(255,255,255,.14)', color: '#fff' }}>
              <span className={`mb-1 block h-[5px] rounded ${sev === 'running' ? 'animate-pulse' : ''}`} style={{ background: color }} />
              {t('ov.mod.' + m.key)}
            </a>
          );
        })}
      </div>

      {/* 来源构成条 */}
      <div className="mt-3 flex h-[8px] overflow-hidden rounded">
        {order.filter((k) => counts[k]).map((k) => (<span key={k} style={{ width: `${(counts[k] / total) * 100}%`, background: STATUS[k].color }} />))}
      </div>
      <div className="mt-2 flex flex-wrap gap-3 text-[11px] opacity-90">
        <span>{t('ov.completeness', { n: overview.completeness })}</span>
        {order.filter((k) => counts[k]).map((k) => (
          <span key={k} className="inline-flex items-center gap-1">
            <i className="inline-block h-2 w-2 rounded-[2px]" style={{ background: STATUS[k].color }} />
            {t('ov.status.' + k)} {counts[k]}
          </span>
        ))}
      </div>
    </div>
  );
}

// ---------- action feed ----------
function ActionFeed({ feed }: { feed: { moduleKey: string; kind: string; text: string }[] }) {
  const t = useT();
  const recent = feed.slice(-12).reverse();
  if (!recent.length) return (
    <div className="ios26-card mt-3 flex items-center gap-2 rounded-[12px] px-4 py-3 text-[12px] text-[var(--ios26-muted)]">
      <Loader2 size={13} className="animate-spin" /> {t('ov.starting')}
    </div>
  );
  return (
    <div className="ios26-card mt-3 rounded-[12px] p-3">
      <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold text-[var(--ios26-muted)]"><Activity size={12} /> {t('ov.aiLiveActions')}</div>
      <div className="max-h-[150px] space-y-0.5 overflow-y-auto custom-scrollbar">
        {recent.map((f, i) => (
          <div key={i} className="flex items-start gap-1.5 text-[12px] text-[var(--ios26-text)]" style={i === 0 ? {} : { opacity: 0.6 }}>
            {f.kind === 'search' ? <Search size={11} className="mt-[3px] flex-shrink-0 text-[var(--ov-ext)]" />
              : f.kind === 'conflict' ? <span className="mt-[2px] flex-shrink-0" style={{ color: 'var(--ov-conflict)' }}>⚡</span>
              : f.kind === 'done' ? <span className="mt-[2px] flex-shrink-0" style={{ color: 'var(--ov-verify)' }}>✓</span>
              : <span className="mt-[2px] flex-shrink-0 text-[var(--ios26-faint)]">·</span>}
            <span><b className="text-[var(--ios26-muted)]">[{t('ov.mod.' + f.moduleKey)}]</b> {f.text}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------- summary ----------
function Summary({ overview }: { overview: ProjectOverview }) {
  const t = useT();
  const conflicts: string[] = [];
  const gaps: string[] = [];
  for (const m of MODULES) {
    const block = overview.modules[m.key];
    if (!block || block.status !== 'ready') continue;
    for (const f of m.fields) {
      const fv = block.fields[f.id];
      if (!fv) continue;
      const fieldName = `${t('ov.mod.' + m.key)}·${t('ov.f.' + m.key + '.' + f.id)}`;
      if (fv.status === 'conflict') conflicts.push(`${fieldName}：${(fv.ext?.value || '').slice(0, 40)}`);
      if (fv.status === 'gap') gaps.push(fieldName);
    }
  }
  return (
    <div className="my-4 grid gap-3 md:grid-cols-2">
      <SumCard title={t('ov.conflictList', { n: conflicts.length })} color="var(--ov-conflict)" items={conflicts} empty={t('ov.none')} />
      <SumCard title={t('ov.gapList', { n: gaps.length })} color="var(--ov-gap)" items={gaps} empty={t('ov.none')} />
    </div>
  );
}
function SumCard({ title, color, items, empty }: { title: string; color: string; items: string[]; empty: string }) {
  return (
    <div className="ios26-card rounded-[12px] p-3.5">
      <h3 className="mb-1.5 text-[12.5px] font-black" style={{ color }}>{title}</h3>
      <ul className="space-y-1">
        {items.length ? items.map((x, i) => <li key={i} className="text-[12px] text-[var(--ios26-text)]">· {x}</li>)
          : <li className="text-[12px] text-[var(--ios26-muted)]">{empty}</li>}
      </ul>
    </div>
  );
}

// ---------- module card ----------
function ModuleCard({ meta, block, phase, onRetry }: {
  meta: typeof MODULES[number]; block?: OverviewModule; phase?: string; onRetry: () => void;
}) {
  const t = useT();
  const isRunning = !block || block.status === 'running';
  const isError = block?.status === 'error';
  const allGap = !!block && block.status === 'ready' && meta.fields.every((f) => (block.fields[f.id]?.status ?? 'gap') === 'gap');
  return (
    <div id={`ov-${meta.key}`} className="ios26-card mb-3 overflow-hidden rounded-[13px]" style={{ scrollMarginTop: 12 }}>
      <div className="flex items-center gap-2 border-b border-[var(--ios26-border)] px-4 py-2.5">
        <h2 className="text-[14px] font-black text-[var(--ios26-text)]">{meta.icon} {t('ov.mod.' + meta.key)}</h2>
        {block && block.status === 'ready' && <span className="text-[10px] text-[var(--ios26-faint)]">v{block.version}</span>}
        {isRunning && <Loader2 size={12} className="animate-spin text-[var(--ios26-muted)]" />}
        <div className="ml-auto flex items-center gap-1.5">
          {!isRunning && (
            <button onClick={onRetry} title={t('ov.retryTitle')}
              className="ios26-icon-button flex items-center gap-1 rounded-[9px] px-2 py-1 text-[10.5px] font-bold">
              <RotateCw size={11} /> {isError ? t('ov.retry') : t('ov.update')}
            </button>
          )}
        </div>
      </div>
      <div className="px-4 py-2">
        {isRunning ? (
          <div className="flex items-center gap-2 px-1 py-2 text-[12.5px] text-[var(--ios26-muted)]">
            <Loader2 size={13} className="animate-spin" />{phase || t('ov.investigating')}
          </div>
        ) : isError ? (
          <div className="rounded-[9px] px-3 py-2.5 text-[12.5px]" style={{ background: 'var(--ov-conflict-bg)', color: 'var(--ov-conflict)' }}>
            {t('ov.moduleFailed', { err: block?.error?.slice(0, 80) || t('ov.unknownError') })}
          </div>
        ) : allGap ? (
          <div className="rounded-[9px] px-3 py-2.5 text-[12.5px]" style={{ background: 'var(--ov-gap-bg)', color: 'var(--ov-gap)' }}>
            {t('ov.allGap', { fields: meta.fields.map((f) => t('ov.f.' + meta.key + '.' + f.id)).join(' / ') })}
          </div>
        ) : (
          <>
            {meta.fields.map((f) => <FieldRow key={f.id} label={t('ov.f.' + meta.key + '.' + f.id)} field={block?.fields[f.id]} refs={block?.references} />)}
            {block?.background?.text && <BackgroundBlock text={block.background.text} refs={block?.references} />}
            {block?.references?.length ? <RefList refs={block.references} /> : null}
          </>
        )}
      </div>
    </div>
  );
}

type Ref = { n: number; title: string; url: string; site?: string };

/** 把正文里的 [n] 渲染成可点上标，指向 references[n]；无引用表则去掉裸标记 */
function CitedText({ text, refs }: { text: string; refs?: Ref[] }) {
  if (!refs?.length) return <>{text.replace(/\s*\[\d+\]/g, '')}</>;
  const byN = new Map(refs.map((r) => [r.n, r]));
  const parts = text.split(/(\[\d+\])/g);
  return (
    <>
      {parts.map((p, i) => {
        const m = p.match(/^\[(\d+)\]$/);
        if (m) {
          const r = byN.get(Number(m[1]));
          return r ? (
            <a key={i} href={r.url} target="_blank" rel="noopener" title={r.title}
              className="mx-[1px] align-super text-[9px] font-bold no-underline" style={{ color: 'var(--ov-ext)' }}>[{r.n}]</a>
          ) : null;
        }
        return <span key={i}>{p}</span>;
      })}
    </>
  );
}

function RefList({ refs }: { refs: Ref[] }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-2.5 border-t border-dashed border-[var(--ios26-border)] pt-2">
      <button onClick={() => setOpen((o) => !o)} className="flex items-center gap-1 text-[11px] font-bold text-[var(--ios26-muted)]">
        <Link2 size={11} /> {t('ov.references', { n: refs.length })} {open ? '▾' : '▸'}
      </button>
      {open && (
        <ol className="mt-1.5 space-y-1">
          {refs.map((r) => (
            <li key={r.n} className="text-[11.5px] leading-relaxed">
              <span className="text-[var(--ios26-faint)]">[{r.n}]</span>{' '}
              <a href={r.url} target="_blank" rel="noopener" className="underline" style={{ color: 'var(--ov-ext)' }}>{r.title.slice(0, 44)}</a>
              {r.site && <span className="ml-1 text-[var(--ios26-faint)]">· {r.site}</span>}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function BackgroundBlock({ text, refs }: { text: string; refs?: Ref[] }) {
  const t = useT();
  return (
    <div className="mt-2.5 rounded-[10px] p-3" style={{ background: 'var(--ov-ext-bg)' }}>
      <div className="mb-1 flex items-center gap-1.5 text-[11px] font-bold" style={{ color: 'var(--ov-ext)' }}>{t('ov.externalBg')}</div>
      <p className="text-[12.5px] leading-relaxed text-[var(--ios26-text)]"><CitedText text={text} refs={refs} /></p>
    </div>
  );
}

// ---------- field row ----------
function FieldRow({ label, field, refs }: { label: string; field?: OverviewField; refs?: Ref[] }) {
  const t = useT();
  const st = field?.status ?? 'gap';
  const meta = STATUS[st];
  const showSub = !!field?.ext && (st === 'conflict' || st === 'ext');
  const raw = fieldText(field);
  const isJson = /^\s*[[{]/.test(raw); // 兜底：裸 JSON 不当文字显示，交给图表
  const text = isJson ? (field?.viz ? '' : t('ov.seeChart')) : raw;
  return (
    <div className="border-b border-dashed border-[var(--ios26-border)] py-2 last:border-b-0">
      <div className="grid grid-cols-[84px_1fr_auto] items-baseline gap-2.5">
        <span className="text-[12px] font-semibold text-[var(--ios26-muted)]">{label}</span>
        <span className="text-[13px] text-[var(--ios26-text)]">
          {text ? text : <span className="italic text-[var(--ios26-faint)]">{t('ov.undisclosed')}</span>}
          {field?.bp && !isJson && <SrcTag src={field.bp} />}
        </span>
        <span className="rounded-[5px] px-1.5 py-[1.5px] text-[10px] font-black" style={{ color: meta.color, background: meta.bg }}>{t('ov.status.' + st)}</span>
      </div>
      {field?.viz && <div className="mt-2 pl-[96px] max-[680px]:pl-0"><Viz viz={field.viz} /></div>}
      {showSub && (
        <div className="mt-1.5 ml-[96px] max-[680px]:ml-0 rounded-[8px] px-2.5 py-1.5 text-[12px]"
          style={st === 'conflict' ? { background: 'var(--ov-conflict-bg)', color: 'var(--ov-conflict)' } : { background: 'var(--ov-ext-bg)', color: 'var(--ov-ext)' }}>
          <b>{t('ov.externalPrefix')}</b><CitedText text={field!.ext!.value} refs={refs} />
        </div>
      )}
    </div>
  );
}
function SrcTag({ src }: { src: NonNullable<OverviewField['bp']> }) {
  const t = useT();
  return <span className="ml-1.5 text-[10.5px] text-[var(--ios26-faint)]">{src.annex ? t('ov.bpAnnex') : 'BP'} p.{src.page ?? '?'}</span>;
}

// ---------- viz ----------
function Viz({ viz }: { viz: NonNullable<OverviewField['viz']> }) {
  const t = useT();
  if (viz.type === 'stepper') return (
    <div className="flex items-center gap-1.5">
      {viz.steps.map((s, i) => (
        <span key={s} className="rounded-[8px] px-2.5 py-1 text-[11px] font-bold"
          style={i === viz.cur ? { background: 'var(--ios26-primary-bg)', color: 'var(--ios26-primary-text)' }
            : i < viz.cur ? { background: 'var(--ov-verify-bg)', color: 'var(--ov-verify)' }
            : { background: 'var(--ios26-chip-bg)', color: 'var(--ios26-faint)' }}>{s}</span>
      ))}
    </div>
  );
  if (viz.type === 'tags') return (
    <div className="flex flex-wrap gap-1.5">{viz.items.map((t) => <span key={t} className="ios26-chip rounded-[8px] px-2 py-0.5 text-[11.5px] font-semibold">{t}</span>)}</div>
  );
  if (viz.type === 'ip') {
    const hot = viz.items.find((i) => i.hot);
    return (
      <div>
        <div className="flex h-[16px] overflow-hidden rounded border border-[var(--ios26-border)]">
          {viz.items.map((it, i) => <span key={i} title={`${it.label} ${it.v}`} style={{ width: `${(it.v / viz.total) * 100}%`, background: it.hot ? 'var(--ov-conflict)' : '#cbd5e1' }} />)}
        </div>
        <div className="mt-1 text-[11.5px] text-[var(--ios26-muted)]">{t('ov.viz.ipTotal', { n: viz.total })}{hot && <> · <b style={{ color: 'var(--ov-conflict)' }}>{t('ov.viz.ipHot', { label: hot.label, v: hot.v })}</b></>}</div>
      </div>
    );
  }
  if (viz.type === 'donut') {
    let acc = 0;
    const stops = viz.items.map((it, i) => { const f = acc; acc += it.v; return `${PAL[i % PAL.length]} ${f}% ${acc}%`; }).join(',');
    return (
      <div className="flex items-center gap-4">
        <div className="relative h-[84px] w-[84px] flex-shrink-0 rounded-full" style={{ background: `conic-gradient(${stops})` }}>
          <span className="absolute inset-[20px] rounded-full" style={{ background: 'var(--ios26-bg-soft)' }} />
        </div>
        <div className="space-y-1">{viz.items.map((it, i) => (
          <div key={i} className="flex items-center gap-2 text-[12.5px] text-[var(--ios26-text)]"><i className="h-2.5 w-2.5 rounded-[2px]" style={{ background: PAL[i % PAL.length] }} />{it.label} {it.v}</div>
        ))}</div>
      </div>
    );
  }
  if (viz.type === 'finance') {
    const W = 320, H = 130, pad = 32, base = H - 24;
    const maxRev = Math.max(...viz.years.map((y) => y.rev)) * 1.18 || 1, maxM = 25, n = viz.years.length, slot = (W - pad * 2) / n;
    const pts = viz.years.map((y, i) => { const cx = pad + slot * i + slot / 2; const my = base - ((y.margin ?? 0) / maxM) * (base - 20); return `${cx},${my}`; });
    return (
      <div>
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-w-[330px]">
          <line x1={pad} y1={base} x2={W - pad} y2={base} stroke="var(--ios26-border)" />
          {viz.years.map((y, i) => { const cx = pad + slot * i + slot / 2; const bh = (y.rev / maxRev) * (base - 22); return (
            <g key={i}>
              <rect x={cx - 16} y={base - bh} width={32} height={bh} rx={3} fill="#3b82f6" />
              <text x={cx} y={base - bh - 4} textAnchor="middle" fontSize={9} fill="var(--ios26-text)">{y.rev}</text>
              <text x={cx} y={base + 13} textAnchor="middle" fontSize={9} fill="var(--ios26-muted)">{y.y}</text>
              {y.margin != null && <text x={cx} y={base - ((y.margin) / maxM) * (base - 20) - 6} textAnchor="middle" fontSize={8} fill="#e5484d">{y.margin}%</text>}
            </g>
          ); })}
          <polyline points={pts.join(' ')} fill="none" stroke="#e5484d" strokeWidth={2} />
          {pts.map((p, i) => { const [x, y] = p.split(','); return <circle key={i} cx={x} cy={y} r={3} fill="#e5484d" />; })}
        </svg>
        <div className="flex gap-3 text-[11px] text-[var(--ios26-muted)]"><span>{t('ov.viz.revenue')}</span><span style={{ color: '#e5484d' }}>{t('ov.viz.netMargin')}</span></div>
      </div>
    );
  }
  if (viz.type === 'timeline') return (
    <div className="flex overflow-x-auto pt-1">
      {viz.events.map((e, i) => (
        <div key={i} className="relative min-w-[80px] flex-1 px-1 text-center">
          <span className="absolute left-0 right-0 top-[5px] h-[2px]" style={{ background: 'var(--ios26-border)' }} />
          <span className="relative z-10 mx-auto mb-1 block h-[9px] w-[9px] rounded-full" style={{ background: '#16345f' }} />
          <div className="text-[11px] font-black text-[var(--ios26-text)]">{e.y}</div>
          <div className="text-[10.5px] text-[var(--ios26-muted)]">{e.t}</div>
        </div>
      ))}
    </div>
  );
  if (viz.type === 'members') return (
    <div className="flex flex-wrap gap-2">{viz.list.map((m, i) => (
      <div key={i} className="ios26-card-subtle flex items-center gap-2 rounded-[10px] px-2.5 py-1.5">
        <span className="flex h-7 w-7 items-center justify-center rounded-full text-[12px] font-black" style={{ background: '#16345f', color: '#fff' }}>{m.name.slice(0, 1)}</span>
        <div><div className="text-[12.5px] font-bold text-[var(--ios26-text)]">{m.name}</div><div className="text-[10.5px] text-[var(--ios26-muted)]">{m.role}</div></div>
      </div>
    ))}</div>
  );
  if (viz.type === 'table') return (
    <table className="w-full max-w-[440px] border-collapse text-[12px]">
      <thead><tr>{viz.cols.map((c) => <th key={c} className="border border-[var(--ios26-border)] bg-[var(--ios26-surface-soft)] px-2 py-1 text-left text-[var(--ios26-muted)]">{c}</th>)}</tr></thead>
      <tbody>{viz.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className="border border-[var(--ios26-border)] px-2 py-1 text-[var(--ios26-text)]">{c}</td>)}</tr>)}</tbody>
    </table>
  );
  return null;
}
