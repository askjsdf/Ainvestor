import {
  FileText,
  Presentation,
  Loader2,
  PanelRightClose,
  Download,
  Eye,
  Check,
  Play,
  ArrowRight,
  RotateCcw,
  Lock,
} from 'lucide-react';
import {
  PIPELINE_STAGE_IDS,
  PIPELINE_STAGE_MAP,
  stageIndex,
  nextStageId,
  stageTitle,
  isDeepResearchStage,
  type Deliverable,
  type Report,
} from '@ainvestor/shared';
import { useWorkstationStore } from '@/store/workstationStore';
import { client } from '@/services';
import { useState } from 'react';

type StageStatus = 'done' | 'running' | 'ready' | 'idle' | 'locked';

interface Props {
  onOpenReport: (report: Report) => void;
  onCollapse?: () => void;
}

export function StudioPanel({ onOpenReport, onCollapse }: Props) {
  const project = useWorkstationStore((s) => s.project);
  const run = useWorkstationStore((s) => s.run);
  const reports = useWorkstationStore((s) => s.reports);
  const deliverables = useWorkstationStore((s) => s.deliverables);
  const startWorkflow = useWorkstationStore((s) => s.startWorkflow);
  const startResearch = useWorkstationStore((s) => s.startResearch);
  const advanceStage = useWorkstationStore((s) => s.advanceStage);
  const gotoStage = useWorkstationStore((s) => s.gotoStage);

  // 深度研究阶段走「计划卡」流程，其余阶段直接跑
  const runStage = (id: string) => {
    if (isDeepResearchStage(id)) void startResearch(id);
    else void startWorkflow(id);
  };
  const projectId = useWorkstationStore((s) => s.projectId);
  const [expOpen, setExpOpen] = useState(false);
  const [tab, setTab] = useState<'flow' | 'outputs'>('flow');

  const currentStage = project?.currentStage ?? 'background_check';
  const curIdx = stageIndex(currentStage);
  const overviewStatus = project?.overview?.status;
  // 当前阶段是否在跑：背景调查看 overview.status；其余看 run.status（同一时刻只跑一个阶段）
  const busy = currentStage === 'background_check' ? overviewStatus === 'running' : run?.status === 'running';

  const stageHasArtifact = (id: string): boolean => {
    if (id === 'background_check') return overviewStatus === 'ready' || overviewStatus === 'partial';
    const def = PIPELINE_STAGE_MAP[id];
    if (!def?.agentId) return false;
    const kind = def.kind ?? 'report';
    return reports.some(
      (r) => r.agentId === def.agentId && (r.kind ?? 'report') === kind && r.status === 'ready' && (r.isLatest ?? true),
    );
  };

  const stageStatus = (idx: number, id: string): StageStatus => {
    if (idx < curIdx) return 'done';
    if (idx > curIdx) return 'locked';
    if (busy) return 'running';
    return stageHasArtifact(id) ? 'ready' : 'idle';
  };

  const curStatus = stageStatus(curIdx, currentStage);
  const next = nextStageId(currentStage);
  const curTitle = stageTitle(currentStage);

  // 底部主行动按钮（随当前阶段子态变化）
  const primary: { label: string; icon: typeof Play; onClick?: () => void; disabled: boolean; spin?: boolean } =
    curStatus === 'running'
      ? { label: `${curTitle}进行中…`, icon: Loader2, disabled: true, spin: true }
      : curStatus === 'idle'
        ? { label: `开始${curTitle}`, icon: Play, disabled: false, onClick: () => runStage(currentStage) }
        : next // ready 且有下一步
          ? { label: `进入下一步：${stageTitle(next)}`, icon: ArrowRight, disabled: false, onClick: () => void advanceStage() }
          : { label: '全流程已完成', icon: Check, disabled: true };

  const onRowClick = (id: string, st: StageStatus) => {
    if (st === 'locked' || st === 'running') return;
    if (st === 'done') {
      if (confirm(`回到「${stageTitle(id)}」阶段？其后的步骤将重新锁定（已产出的内容会保留）。`)) void gotoStage(id);
      return;
    }
    // 当前阶段：idle=开始；ready=重做（二次确认）
    if (st === 'idle') runStage(id);
    else if (st === 'ready' && confirm(`重做「${stageTitle(id)}」阶段？将基于最新资料重新生成。`)) runStage(id);
  };

  const outputCount =
    reports.filter((r) => r.status === 'ready' && (r.isLatest ?? true)).length + deliverables.length;

  return (
    <div className="ios26-sidebar flex h-full w-full flex-col rounded-[14px]">
      {/* Tab 头：固定流程 / 产出物 */}
      <div className="flex items-center gap-2 border-b border-black/5 px-3 py-2.5 dark:border-white/12">
        <div className="ios26-segment flex flex-1 gap-0.5 rounded-[11px] p-0.5">
          <button
            onClick={() => setTab('flow')}
            className={`flex-1 rounded-[9px] px-2 py-1.5 text-[12px] font-bold transition-all ${
              tab === 'flow' ? 'ios26-segment-active' : 'text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-200'
            }`}
          >
            固定流程
          </button>
          <button
            onClick={() => setTab('outputs')}
            className={`flex-1 rounded-[9px] px-2 py-1.5 text-[12px] font-bold transition-all ${
              tab === 'outputs' ? 'ios26-segment-active' : 'text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-200'
            }`}
          >
            产出物{outputCount > 0 ? ` (${outputCount})` : ''}
          </button>
        </div>
        {onCollapse && (
          <button
            type="button"
            onClick={onCollapse}
            title="收起右侧栏"
            aria-label="收起右侧栏"
            className="ios26-icon-button rounded-[11px] p-1.5"
          >
            <PanelRightClose size={14} />
          </button>
        )}
      </div>

      {/* 固定流程 Tab */}
      {tab === 'flow' && (
      <>
      <div className="flex-1 overflow-y-auto custom-scrollbar px-3 py-3">
        <div className="space-y-0">
          {PIPELINE_STAGE_IDS.map((id, index) => {
            const sTitle = stageTitle(id);
            const st = stageStatus(index, id);
            const isActive = index === curIdx;
            const stepNumber = String(index + 1).padStart(2, '0');
            const title =
              st === 'done'
                ? `${sTitle}（已完成，点击可回到此阶段）`
                : st === 'locked'
                  ? `${sTitle}（完成当前阶段后解锁）`
                  : st === 'ready'
                    ? `${sTitle}（点击可重做本阶段）`
                    : sTitle;
            return (
              <button
                key={id}
                onClick={() => onRowClick(id, st)}
                aria-current={isActive ? 'step' : undefined}
                title={title}
                disabled={st === 'locked' || st === 'running'}
                className={`group relative grid w-full grid-cols-[40px_1fr] gap-2.5 px-2.5 py-2.5 text-left transition-all ${
                  isActive
                    ? 'bg-black/[0.04] dark:bg-white/10'
                    : st === 'done'
                      ? 'bg-white/40 dark:bg-white/8 hover:bg-black/[0.03] dark:hover:bg-white/10'
                      : 'bg-white/20 dark:bg-white/6'
                } ${st === 'locked' ? 'opacity-45' : ''} disabled:cursor-not-allowed`}
              >
                {index < PIPELINE_STAGE_IDS.length - 1 && (
                  <span className="absolute left-[30px] top-11 h-[calc(100%-8px)] w-px bg-black/12 dark:bg-white/22" />
                )}
                <div
                  className={`relative z-10 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full border text-[10px] font-black tabular-nums ${
                    isActive
                      ? 'border-black bg-black text-white shadow-[0_8px_18px_rgba(0,0,0,.22)] dark:border-white dark:bg-white dark:text-black'
                      : st === 'done'
                        ? 'border-black/20 bg-neutral-900 text-white dark:border-white/30 dark:bg-white/18 dark:text-white'
                        : 'border-black/10 bg-white/65 text-neutral-500 dark:border-white/16 dark:bg-white/10 dark:text-neutral-300'
                  }`}
                >
                  {st === 'running' ? (
                    <Loader2 size={13} className="animate-spin" />
                  ) : st === 'done' ? (
                    <Check size={14} strokeWidth={3} />
                  ) : st === 'locked' ? (
                    <Lock size={11} />
                  ) : (
                    stepNumber
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <span className="block truncate text-[12px] font-bold leading-tight text-[var(--ios26-text)]">{sTitle}</span>
                  <p className="mt-0.5 truncate text-[10px] leading-4 text-neutral-500 dark:text-neutral-300/90">
                    {st === 'running' ? '深度调研中…' : st === 'done' ? '已完成' : isActive && st === 'ready' ? '已出稿 · 可改或进入下一步' : isActive && st === 'idle' ? '待开始' : st === 'locked' ? '待解锁' : ''}
                  </p>
                </div>
                {isActive && st === 'ready' && (
                  <RotateCcw
                    size={13}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 opacity-0 transition-opacity group-hover:opacity-100"
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* 主行动按钮：固定流程底部常驻 */}
      <div className="border-t border-black/5 px-3 py-2.5 dark:border-white/12">
        <button
          onClick={() => {
            if (primary.disabled) return;
            primary.onClick?.();
          }}
          disabled={primary.disabled}
          className="ios26-primary flex h-9 w-full items-center justify-center gap-1.5 rounded-[13px] text-[12px] font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-60"
        >
          <primary.icon size={14} className={primary.spin ? 'animate-spin' : ''} />
          <span className="truncate">{primary.label}</span>
        </button>
      </div>
      </>
      )}

      {/* 产出物 Tab */}
      {tab === 'outputs' && (
      <div className="flex-1 overflow-y-auto custom-scrollbar px-4 py-3">
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-[17px] font-black leading-6 text-[var(--ios26-text)]">产出物</h3>
          {reports.some((r) => r.status === 'ready') && projectId && (
            <div className="relative">
              <button
                onClick={() => setExpOpen((v) => !v)}
                className="ios26-chip flex items-center gap-1 rounded-[10px] px-2 py-1 text-[11px] font-bold"
              >
                <Download size={12} /> 导出整套 ▾
              </button>
              {expOpen && (
                <div className="ios26-menu absolute right-0 top-8 z-50 w-28 overflow-hidden rounded-[12px] py-1">
                  {(['word', 'pdf', 'ppt'] as const).map((f) => (
                    <button
                      key={f}
                      onClick={() => { setExpOpen(false); void client.exportBundle(projectId, f); }}
                      className="flex w-full px-3 py-2 text-left text-xs font-semibold text-[var(--ios26-text)] hover:bg-black/[0.05] dark:hover:bg-white/10"
                    >
                      {f === 'word' ? '导出 Word' : f === 'pdf' ? '导出 PDF' : '导出 PPT'}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
        <div className="space-y-0">
          {reports.filter((r) => r.status === 'ready' && (r.isLatest ?? true)).map((r) => (
            <ReportRow key={r.id} report={r} onOpen={() => onOpenReport(r)} />
          ))}
          {deliverables.map((d) => (
            <DeliverableRow key={d.id} deliverable={d} />
          ))}
          {reports.length === 0 && deliverables.length === 0 && (
            <div className="ios26-card-subtle rounded-[14px] border-dashed py-8 text-center text-xs text-neutral-400">
              暂无产出
              <br />
              点击「固定流程」开始，或与投资总监对话
            </div>
          )}
        </div>
      </div>
      )}
    </div>
  );
}

function ReportRow({ report, onOpen }: { report: Report; onOpen: () => void }) {
  const streaming = report.status === 'streaming';
  return (
      <button
        onClick={onOpen}
        className="group flex w-full items-center gap-2.5 border-b border-black/8 p-2.5 text-left transition-colors last:border-b-0 hover:bg-black/[0.03] dark:border-white/12 dark:hover:bg-white/8"
      >
      <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-[10px] bg-neutral-100 text-black">
        <FileText size={16} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <p className="truncate text-xs font-bold text-[var(--ios26-text)]">{report.title}</p>
          {(report.version ?? 0) > 0 && (
            <span
              className={`flex-shrink-0 rounded-[6px] px-1.5 py-0.5 text-[9px] font-black ${
                report.isLatest
                  ? 'bg-black text-white dark:bg-white dark:text-black'
                  : 'bg-neutral-200 text-neutral-500 dark:bg-white/10 dark:text-neutral-300'
              }`}
              title={report.isLatest ? '最新版本' : '历史版本'}
            >
              v{report.version}{report.isLatest ? ' · 最新' : ''}
            </span>
          )}
        </div>
        <p className="flex items-center gap-1 text-[10px] text-neutral-400 dark:text-neutral-300">
          {streaming ? (
            <>
              <Loader2 size={9} className="animate-spin" /> 撰写中
            </>
          ) : report.totalScore != null ? (
            `综合 ${report.totalScore} 分`
          ) : (
            '已完成'
          )}
        </p>
      </div>
      <Eye size={14} className="text-neutral-300 group-hover:text-black dark:text-neutral-400 dark:group-hover:text-white" />
    </button>
  );
}

function DeliverableRow({ deliverable }: { deliverable: Deliverable }) {
  const generating = deliverable.status === 'generating';
  return (
    <div className="flex items-center gap-2.5 border-b border-black/8 px-2.5 py-2.5 last:border-b-0 dark:border-white/12">
      <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-[10px] bg-neutral-100 text-black">
        {deliverable.kind === 'ppt' ? <Presentation size={16} /> : <FileText size={16} />}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs font-bold text-[var(--ios26-text)]">{deliverable.name}</p>
        <p className="text-[10px] text-neutral-400 dark:text-neutral-300">
          {generating ? `生成中 ${deliverable.progress}%` : deliverable.updatedAt}
        </p>
      </div>
      {generating ? (
        <Loader2 size={14} className="animate-spin text-black dark:text-white" />
      ) : (
        <button
          onClick={() => client.downloadDeliverable(deliverable.projectId, deliverable.id, deliverable.name)}
          title="下载"
          className="text-neutral-300 hover:text-black dark:text-neutral-300 dark:hover:text-white"
        >
          <Download size={14} />
        </button>
      )}
    </div>
  );
}
