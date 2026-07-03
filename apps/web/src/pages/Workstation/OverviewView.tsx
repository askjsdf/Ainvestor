/**
 * 项目总览页：读 store.project.overview（背景调查产物），按统一字段结构渲染。
 * B 方案：主线截图风 + 矛盾折叠副线 + 轻量可视化；状态色走 --ov-* 令牌（明暗自适应）。
 * 支持：背景调查实时进度（进度条 + 体检矩阵渐亮 + 动作流）、模块完成即渲染、
 *       每模块「AI过程」按钮查看持久化的调研动作（调试用）。
 */
import { useMemo, useState } from 'react';
import { Loader2, ScanSearch, RotateCw, FileSearch, Activity, X, Search, Link2, Download } from 'lucide-react';
import type { OverviewField, OverviewFieldStatus, OverviewModule, OverviewModuleKey, OverviewStep, ProjectOverview } from '@ainvestor/shared';
import { useWorkstationStore } from '@/store/workstationStore';
import { client } from '@/services';

const MODULES: { key: OverviewModuleKey; label: string; icon: string; fields: { id: string; label: string }[] }[] = [
  { key: 'positioning', label: '定位', icon: '🎯', fields: [
    { id: 'oneLiner', label: '一句话定位' }, { id: 'sector', label: '赛道' }, { id: 'stage', label: '阶段' }, { id: 'location', label: '地点' }] },
  { key: 'team', label: '团队', icon: '👥', fields: [
    { id: 'members', label: '核心成员' }, { id: 'size', label: '团队规模' }, { id: 'equity', label: '股权结构' }] },
  { key: 'product', label: '产品与技术', icon: '🛠️', fields: [
    { id: 'form', label: '产品形态' }, { id: 'rdStage', label: '研发阶段' }, { id: 'moat', label: '技术壁垒' }, { id: 'ip', label: '知识产权' }] },
  { key: 'market', label: '市场', icon: '📈', fields: [
    { id: 'size', label: '市场规模' }, { id: 'growth', label: '增长率' }, { id: 'customer', label: '目标客户' }, { id: 'policy', label: '政策趋势' }] },
  { key: 'competition', label: '竞争', icon: '🥊', fields: [
    { id: 'competitors', label: '主要竞品' }, { id: 'diff', label: '差异化' }, { id: 'landscape', label: '格局判断' }] },
  { key: 'businessModel', label: '商业模式', icon: '💰', fields: [
    { id: 'revenue', label: '收入来源' }, { id: 'customerType', label: '客户类型' }, { id: 'unitEcon', label: '单位经济' }] },
  { key: 'traction', label: '牵引/进展', icon: '📊', fields: [
    { id: 'revenueHist', label: '历史营收' }, { id: 'keyCustomers', label: '关键客户' }, { id: 'milestones', label: '里程碑' }, { id: 'scale', label: '规模指标' }] },
  { key: 'financials', label: '财务', icon: '🧾', fields: [
    { id: 'histFin', label: '历史财务' }, { id: 'forecast', label: '财务预测' }, { id: 'grossMargin', label: '毛利率' }] },
  { key: 'funding', label: '融资诉求', icon: '🤝', fields: [
    { id: 'round', label: '本轮' }, { id: 'use', label: '资金用途' }, { id: 'history', label: '历史轮次' }] },
  { key: 'risk', label: '风险', icon: '🚩', fields: [{ id: 'risks', label: '风险点' }] },
];
const MODULE_LABEL: Record<string, string> = { anchors: '锚点', ...Object.fromEntries(MODULES.map((m) => [m.key, m.label])) };

const STATUS: Record<OverviewFieldStatus, { label: string; color: string; bg: string }> = {
  verify: { label: '印证 ✓', color: 'var(--ov-verify)', bg: 'var(--ov-verify-bg)' },
  conflict: { label: '⚡矛盾', color: 'var(--ov-conflict)', bg: 'var(--ov-conflict-bg)' },
  gap: { label: '🕳缺口', color: 'var(--ov-gap)', bg: 'var(--ov-gap-bg)' },
  bp: { label: '仅BP', color: 'var(--ov-bp)', bg: 'var(--ov-bp-bg)' },
  ext: { label: '外部补充', color: 'var(--ov-ext)', bg: 'var(--ov-ext-bg)' },
};
const PAL = ['#16345f', '#3b82f6', '#93c5fd', '#c7d2fe'];

export function OverviewView() {
  const overview = useWorkstationStore((s) => s.project?.overview);
  const projectId = useWorkstationStore((s) => s.projectId);
  const progress = useWorkstationStore((s) => s.overviewProgress);
  const startWorkflow = useWorkstationStore((s) => s.startWorkflow);
  const retry = useWorkstationStore((s) => s.retryOverviewModule);
  const [traceKey, setTraceKey] = useState<OverviewModuleKey | null>(null);

  if (!overview || overview.status === 'idle') return <EmptyState onStart={() => startWorkflow('background_check')} />;

  const isRunning = overview.status === 'running';
  const canExport = overview.status === 'ready' || overview.status === 'partial';
  const traceModule = traceKey ? overview.modules[traceKey] : undefined;

  return (
    <div className="ios26-card-subtle h-full overflow-y-auto custom-scrollbar rounded-[14px]">
      <div className="mx-auto max-w-3xl p-5">
        {canExport && projectId && (
          <div className="mb-3 flex justify-end">
            <OverviewExportMenu projectId={projectId} />
          </div>
        )}
        <Hero overview={overview} isRunning={isRunning} onRegen={() => startWorkflow('background_check')} />
        {isRunning && <ActionFeed feed={progress.feed} />}
        <Summary overview={overview} />
        {MODULES.map((m) => (
          <ModuleCard key={m.key} meta={m} block={overview.modules[m.key]} phase={progress.phase[m.key]}
            onRetry={() => retry(m.key)} onTrace={() => setTraceKey(m.key)} />
        ))}
      </div>
      {traceKey && <TraceModal label={MODULE_LABEL[traceKey]} block={traceModule} onClose={() => setTraceKey(null)} />}
    </div>
  );
}

/** 背景调查导出下拉（Word / PDF / PPT） */
function OverviewExportMenu({ projectId }: { projectId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        className="ios26-chip flex items-center gap-1 rounded-[10px] px-2.5 py-1.5 text-[11px] font-bold"
      >
        <Download size={13} /> 导出背景调查 ▾
      </button>
      {open && (
        <div className="ios26-menu absolute right-0 top-9 z-50 w-28 overflow-hidden rounded-[12px] py-1">
          {(['word', 'pdf', 'ppt'] as const).map((f) => (
            <button
              key={f}
              onClick={() => { setOpen(false); void client.exportOverview(projectId, f); }}
              className="flex w-full px-3 py-2 text-left text-xs font-semibold text-[var(--ios26-text)] hover:bg-black/[0.05] dark:hover:bg-white/10"
            >
              {f === 'word' ? '导出 Word' : f === 'pdf' ? '导出 PDF' : '导出 PPT'}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------- states ----------
function EmptyState({ onStart }: { onStart: () => void }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 text-center text-[var(--ios26-muted)]">
      <FileSearch size={36} className="text-[var(--ios26-faint)]" />
      <div>
        <p className="text-sm font-bold text-[var(--ios26-text)]">还没有项目总览</p>
        <p className="mt-1 text-xs">先上传 BP 等资料，再点「背景调查」生成事实档案（BP 提取 + 外部核验 + 资料缺口）</p>
      </div>
      <button onClick={onStart} className="ios26-primary flex items-center gap-1.5 rounded-[12px] px-4 py-2 text-xs font-bold">
        <ScanSearch size={14} /> 开始背景调查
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
function Hero({ overview, isRunning, onRegen }: { overview: ProjectOverview; isRunning: boolean; onRegen: () => void }) {
  const oneLiner = fieldText(val(overview, 'positioning', 'oneLiner')) || (isRunning ? '正在建立项目总览…' : '（暂无一句话定位）');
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
          <div className="text-[11px] tracking-widest opacity-60">项目总览 · OVERVIEW</div>
          <div className="mt-1.5 flex items-center gap-2 text-[15px] font-semibold leading-snug">
            {isRunning && <Loader2 size={15} className="animate-spin opacity-80" />}{oneLiner}
          </div>
        </div>
        <button onClick={onRegen} disabled={isRunning}
          className="flex flex-shrink-0 items-center gap-1 rounded-[10px] px-2.5 py-1.5 text-[11px] font-bold disabled:opacity-40"
          style={{ background: 'rgba(255,255,255,.14)', border: '1px solid rgba(255,255,255,.2)' }}>
          <RotateCw size={12} /> {isRunning ? '调查中' : '重新生成'}
        </button>
      </div>

      {/* 进度条（运行中） */}
      {isRunning && (
        <div className="mt-3">
          <div className="mb-1 flex justify-between text-[11px] opacity-85"><span>背景调查进行中…</span><span>{done}/{MODULES.length} 模块</span></div>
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
              {m.label}
            </a>
          );
        })}
      </div>

      {/* 来源构成条 */}
      <div className="mt-3 flex h-[8px] overflow-hidden rounded">
        {order.filter((k) => counts[k]).map((k) => (<span key={k} style={{ width: `${(counts[k] / total) * 100}%`, background: STATUS[k].color }} />))}
      </div>
      <div className="mt-2 flex flex-wrap gap-3 text-[11px] opacity-90">
        <span>档案完整度 {overview.completeness}%</span>
        {order.filter((k) => counts[k]).map((k) => (
          <span key={k} className="inline-flex items-center gap-1">
            <i className="inline-block h-2 w-2 rounded-[2px]" style={{ background: STATUS[k].color }} />
            {STATUS[k].label.replace(/[✓⚡🕳]/g, '').trim()} {counts[k]}
          </span>
        ))}
      </div>
    </div>
  );
}

// ---------- action feed ----------
function ActionFeed({ feed }: { feed: { moduleKey: string; kind: string; text: string }[] }) {
  const recent = feed.slice(-12).reverse();
  if (!recent.length) return (
    <div className="ios26-card mt-3 flex items-center gap-2 rounded-[12px] px-4 py-3 text-[12px] text-[var(--ios26-muted)]">
      <Loader2 size={13} className="animate-spin" /> 启动中…
    </div>
  );
  return (
    <div className="ios26-card mt-3 rounded-[12px] p-3">
      <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold text-[var(--ios26-muted)]"><Activity size={12} /> AI 实时动作</div>
      <div className="max-h-[150px] space-y-0.5 overflow-y-auto custom-scrollbar">
        {recent.map((f, i) => (
          <div key={i} className="flex items-start gap-1.5 text-[12px] text-[var(--ios26-text)]" style={i === 0 ? {} : { opacity: 0.6 }}>
            {f.kind === 'search' ? <Search size={11} className="mt-[3px] flex-shrink-0 text-[var(--ov-ext)]" />
              : f.kind === 'conflict' ? <span className="mt-[2px] flex-shrink-0" style={{ color: 'var(--ov-conflict)' }}>⚡</span>
              : f.kind === 'done' ? <span className="mt-[2px] flex-shrink-0" style={{ color: 'var(--ov-verify)' }}>✓</span>
              : <span className="mt-[2px] flex-shrink-0 text-[var(--ios26-faint)]">·</span>}
            <span><b className="text-[var(--ios26-muted)]">[{MODULE_LABEL[f.moduleKey] || f.moduleKey}]</b> {f.text}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------- summary ----------
function Summary({ overview }: { overview: ProjectOverview }) {
  const conflicts: string[] = [];
  const gaps: string[] = [];
  for (const m of MODULES) {
    const block = overview.modules[m.key];
    if (!block || block.status !== 'ready') continue;
    for (const f of m.fields) {
      const fv = block.fields[f.id];
      if (!fv) continue;
      if (fv.status === 'conflict') conflicts.push(`${m.label}·${f.label}：${(fv.ext?.value || '').slice(0, 40)}`);
      if (fv.status === 'gap') gaps.push(`${m.label}·${f.label}`);
    }
  }
  return (
    <div className="my-4 grid gap-3 md:grid-cols-2">
      <SumCard title={`⚠️ 矛盾清单（${conflicts.length}）`} color="var(--ov-conflict)" items={conflicts} empty="暂无" />
      <SumCard title={`🕳️ 资料缺口（${gaps.length}）`} color="var(--ov-gap)" items={gaps} empty="暂无" />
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
function ModuleCard({ meta, block, phase, onRetry, onTrace }: {
  meta: typeof MODULES[number]; block?: OverviewModule; phase?: string; onRetry: () => void; onTrace: () => void;
}) {
  const isRunning = !block || block.status === 'running';
  const isError = block?.status === 'error';
  const allGap = !!block && block.status === 'ready' && meta.fields.every((f) => (block.fields[f.id]?.status ?? 'gap') === 'gap');
  return (
    <div id={`ov-${meta.key}`} className="ios26-card mb-3 overflow-hidden rounded-[13px]" style={{ scrollMarginTop: 12 }}>
      <div className="flex items-center gap-2 border-b border-[var(--ios26-border)] px-4 py-2.5">
        <h2 className="text-[14px] font-black text-[var(--ios26-text)]">{meta.icon} {meta.label}</h2>
        {block && block.status === 'ready' && <span className="text-[10px] text-[var(--ios26-faint)]">v{block.version}</span>}
        {isRunning && <Loader2 size={12} className="animate-spin text-[var(--ios26-muted)]" />}
        <div className="ml-auto flex items-center gap-1.5">
          {block?.trace?.length ? (
            <button onClick={onTrace} title="查看完整 AI 调研过程（调试）"
              className="ios26-icon-button flex items-center gap-1 rounded-[9px] px-2 py-1 text-[10.5px] font-bold">
              <Activity size={11} /> AI过程
            </button>
          ) : null}
          {!isRunning && (
            <button onClick={onRetry} title="基于最新资料 + 外部搜索重做该模块"
              className="ios26-icon-button flex items-center gap-1 rounded-[9px] px-2 py-1 text-[10.5px] font-bold">
              <RotateCw size={11} /> {isError ? '重试' : '更新'}
            </button>
          )}
        </div>
      </div>
      <div className="px-4 py-2">
        {isRunning ? (
          <div className="flex items-center gap-2 px-1 py-2 text-[12.5px] text-[var(--ios26-muted)]">
            <Loader2 size={13} className="animate-spin" />{phase || '调查中…'}
          </div>
        ) : isError ? (
          <div className="rounded-[9px] px-3 py-2.5 text-[12.5px]" style={{ background: 'var(--ov-conflict-bg)', color: 'var(--ov-conflict)' }}>
            该模块调查失败：{block?.error?.slice(0, 80) || '未知错误'} —— 点右上「重试」。
          </div>
        ) : allGap ? (
          <div className="rounded-[9px] px-3 py-2.5 text-[12.5px]" style={{ background: 'var(--ov-gap-bg)', color: 'var(--ov-gap)' }}>
            🕳 本模块资料整体缺失（{meta.fields.map((f) => f.label).join(' / ')} 均未披露）。
          </div>
        ) : (
          <>
            {meta.fields.map((f) => <FieldRow key={f.id} label={f.label} field={block?.fields[f.id]} refs={block?.references} />)}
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
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-2.5 border-t border-dashed border-[var(--ios26-border)] pt-2">
      <button onClick={() => setOpen((o) => !o)} className="flex items-center gap-1 text-[11px] font-bold text-[var(--ios26-muted)]">
        <Link2 size={11} /> 参考来源 ({refs.length}) {open ? '▾' : '▸'}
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
  return (
    <div className="mt-2.5 rounded-[10px] p-3" style={{ background: 'var(--ov-ext-bg)' }}>
      <div className="mb-1 flex items-center gap-1.5 text-[11px] font-bold" style={{ color: 'var(--ov-ext)' }}>🌐 外部行业背景</div>
      <p className="text-[12.5px] leading-relaxed text-[var(--ios26-text)]"><CitedText text={text} refs={refs} /></p>
    </div>
  );
}

// ---------- AI 过程 modal ----------
function TraceModal({ label, block, onClose }: { label: string; block?: OverviewModule; onClose: () => void }) {
  const trace: OverviewStep[] = block?.trace ?? [];
  const icon = (k: string) => k === 'search' ? '🔍' : k === 'conflict' ? '⚡' : k === 'done' ? '✓' : k === 'error' ? '✕' : k === 'synth' ? '⚖️' : '·';
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 p-6 backdrop-blur-sm" onClick={onClose}>
      <div className="ios26-card flex max-h-[80vh] w-full max-w-xl flex-col overflow-hidden rounded-[16px]" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-[var(--ios26-border)] px-5 py-3">
          <h3 className="flex items-center gap-1.5 text-sm font-black text-[var(--ios26-text)]"><Activity size={14} /> AI 调研过程 · {label}</h3>
          <button onClick={onClose} className="ios26-icon-button rounded-[10px] p-1.5"><X size={16} /></button>
        </div>
        <div className="custom-scrollbar flex-1 overflow-y-auto p-4">
          {trace.length ? (
            <ol className="space-y-1.5">
              {trace.map((s, i) => (
                <li key={i} className="flex items-start gap-2 text-[12.5px] leading-relaxed">
                  <span className="mt-[1px] flex-shrink-0 tabular-nums text-[var(--ios26-faint)]">{String(i + 1).padStart(2, '0')}</span>
                  <span className="flex-shrink-0">{icon(s.kind)}</span>
                  <span className={s.kind === 'conflict' ? 'text-[var(--ov-conflict)]' : s.kind === 'error' ? 'text-[var(--ov-conflict)]' : s.kind === 'done' ? 'text-[var(--ov-verify)]' : 'text-[var(--ios26-text)]'}>{s.text}</span>
                </li>
              ))}
            </ol>
          ) : <p className="text-[12.5px] text-[var(--ios26-muted)]">无调研记录。</p>}
        </div>
      </div>
    </div>
  );
}

// ---------- field row ----------
function FieldRow({ label, field, refs }: { label: string; field?: OverviewField; refs?: Ref[] }) {
  const st = field?.status ?? 'gap';
  const meta = STATUS[st];
  const showSub = !!field?.ext && (st === 'conflict' || st === 'ext');
  const raw = fieldText(field);
  const isJson = /^\s*[[{]/.test(raw); // 兜底：裸 JSON 不当文字显示，交给图表
  const text = isJson ? (field?.viz ? '' : '（见图表）') : raw;
  return (
    <div className="border-b border-dashed border-[var(--ios26-border)] py-2 last:border-b-0">
      <div className="grid grid-cols-[84px_1fr_auto] items-baseline gap-2.5">
        <span className="text-[12px] font-semibold text-[var(--ios26-muted)]">{label}</span>
        <span className="text-[13px] text-[var(--ios26-text)]">
          {text ? text : <span className="italic text-[var(--ios26-faint)]">未披露</span>}
          {field?.bp && !isJson && <SrcTag src={field.bp} />}
        </span>
        <span className="rounded-[5px] px-1.5 py-[1.5px] text-[10px] font-black" style={{ color: meta.color, background: meta.bg }}>{meta.label}</span>
      </div>
      {field?.viz && <div className="mt-2 pl-[96px] max-[680px]:pl-0"><Viz viz={field.viz} /></div>}
      {showSub && (
        <div className="mt-1.5 ml-[96px] max-[680px]:ml-0 rounded-[8px] px-2.5 py-1.5 text-[12px]"
          style={st === 'conflict' ? { background: 'var(--ov-conflict-bg)', color: 'var(--ov-conflict)' } : { background: 'var(--ov-ext-bg)', color: 'var(--ov-ext)' }}>
          <b>└ 外部：</b><CitedText text={field!.ext!.value} refs={refs} />
        </div>
      )}
    </div>
  );
}
function SrcTag({ src }: { src: NonNullable<OverviewField['bp']> }) {
  return <span className="ml-1.5 text-[10.5px] text-[var(--ios26-faint)]">{src.annex ? 'BP附件' : 'BP'} p.{src.page ?? '?'}</span>;
}

// ---------- viz ----------
function Viz({ viz }: { viz: NonNullable<OverviewField['viz']> }) {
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
        <div className="mt-1 text-[11.5px] text-[var(--ios26-muted)]">共 {viz.total} 件{hot && <> · <b style={{ color: 'var(--ov-conflict)' }}>{hot.label}仅 {hot.v} 件（红色那一丝）</b></>}</div>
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
        <div className="flex gap-3 text-[11px] text-[var(--ios26-muted)]"><span>■ 营收</span><span style={{ color: '#e5484d' }}>■ 净利率</span></div>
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
