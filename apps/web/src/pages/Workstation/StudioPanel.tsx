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
  Zap,
  Square,
  CircleDot,
} from 'lucide-react';
import {
  PIPELINE_STAGE_IDS,
  PIPELINE_STAGE_MAP,
  DUE_DILIGENCE_SUBSTEPS,
  isDueDiligenceStage,
  normalizeStageId,
  stageIndex,
  nextStageId,
  isDeepResearchStage,
  type AgentId,
  type AgentRuntimeStatus,
  type Deliverable,
  type Report,
} from '@ainvestor/shared';
import { useWorkstationStore } from '@/store/workstationStore';
import { client } from '@/services';
import { useState } from 'react';
import { useT } from '@/i18n';

type StageStatus = 'done' | 'running' | 'ready' | 'idle' | 'locked';

interface Props {
  onOpenReport: (report: Report) => void;
  onCollapse?: () => void;
  /** 启动背景调查时切到「总览」页看进度 */
  onOpenOverview?: () => void;
}

export function StudioPanel({ onOpenReport, onCollapse, onOpenOverview }: Props) {
  const t = useT();
  const sTitle = (id: string) => t('stage.' + normalizeStageId(id));
  const project = useWorkstationStore((s) => s.project);
  const run = useWorkstationStore((s) => s.run);
  const reports = useWorkstationStore((s) => s.reports);
  const deliverables = useWorkstationStore((s) => s.deliverables);
  const startWorkflow = useWorkstationStore((s) => s.startWorkflow);
  const startResearch = useWorkstationStore((s) => s.startResearch);
  const startDueDiligence = useWorkstationStore((s) => s.startDueDiligence);
  const redoDueDiligenceExpert = useWorkstationStore((s) => s.redoDueDiligenceExpert);
  const advanceStage = useWorkstationStore((s) => s.advanceStage);
  const gotoStage = useWorkstationStore((s) => s.gotoStage);
  const startFullPipeline = useWorkstationStore((s) => s.startFullPipeline);
  const stopFullPipeline = useWorkstationStore((s) => s.stopFullPipeline);
  const stopRun = useWorkstationStore((s) => s.stopRun);
  const runtimes = useWorkstationStore((s) => s.agentRuntimes);
  const dd = useWorkstationStore((s) => s.dd);
  const autoPipeline = useWorkstationStore((s) => s.autoPipeline);
  const research = useWorkstationStore((s) => s.research);

  // 深度研究阶段走「计划卡」流程；尽调走「5 Tab 计划卡」；其余（背景调查）直接跑
  const runStage = (id: string) => {
    if (id === 'background_check') onOpenOverview?.(); // 背景调查 → 切到总览看进度
    if (isDueDiligenceStage(id)) void startDueDiligence();
    else if (isDeepResearchStage(id)) void startResearch(id);
    else void startWorkflow(id);
  };
  const projectId = useWorkstationStore((s) => s.projectId);
  const redoStage = useWorkstationStore((s) => s.redoStage);
  const [expOpen, setExpOpen] = useState(false);
  const [tab, setTab] = useState<'flow' | 'outputs'>('flow');
  const [stageAction, setStageAction] = useState<{ id: string; title: string } | null>(null); // 已完成步骤点击 → A/B 选择

  const currentStage = normalizeStageId(project?.currentStage);
  const curIdx = stageIndex(currentStage);
  const overviewStatus = project?.overview?.status;

  // ── 尽调合并阶段派生态 ──
  const ACTIVE_RT: Set<AgentRuntimeStatus> = new Set(['thinking', 'analyzing', 'writing', 'scanning', 'tool_calling', 'speaking', 'meeting']);
  const ddReady = (agentId: AgentId): boolean =>
    reports.some((r) => r.agentId === agentId && (r.kind ?? 'report') === 'report' && r.status === 'ready' && (r.isLatest ?? true));
  const ddSubStatus = (agentId: AgentId): 'done' | 'running' | 'idle' => {
    if (ddReady(agentId)) return 'done';
    return ACTIVE_RT.has(runtimes[agentId]?.status) ? 'running' : 'idle';
  };
  const ddDone = DUE_DILIGENCE_SUBSTEPS.filter((s) => ddReady(s.agentId)).length;
  const ddTotal = DUE_DILIGENCE_SUBSTEPS.length;
  const ddRunningIdx = DUE_DILIGENCE_SUBSTEPS.findIndex((s) => ddSubStatus(s.agentId) === 'running');
  const ddBusy = dd.phase === 'planning' || dd.phase === 'running' || ddRunningIdx >= 0;
  const singleResearchBusy = research.phase === 'planning' || research.phase === 'running';

  // 当前阶段是否在跑：一键全流程时恒忙；背景调查看 overview.status；尽调看 5 专家态；其余看 run/研究态
  const busy = autoPipeline
    ? true
    : currentStage === 'background_check'
      ? overviewStatus === 'running'
      : isDueDiligenceStage(currentStage)
        ? ddBusy
        : run?.status === 'running' || singleResearchBusy;

  const stageHasArtifact = (id: string): boolean => {
    if (id === 'background_check') return overviewStatus === 'ready' || overviewStatus === 'partial';
    if (isDueDiligenceStage(id)) return ddDone >= ddTotal;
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
  const curTitle = sTitle(currentStage);
  const ddRunSub = ddRunningIdx >= 0 ? ' · ' + t('ddsub.' + DUE_DILIGENCE_SUBSTEPS[ddRunningIdx].id) : '';

  type Primary = { label: string; icon: typeof Play; onClick?: () => void; disabled: boolean; spin?: boolean };

  // 底部主行动按钮（随当前阶段子态变化）
  let primary: Primary;
  if (autoPipeline) {
    // 一键全流程：主按钮显示自动推进态（禁用），停止在第二行
    primary = { label: t('studio.autoRunning'), icon: Loader2, disabled: true, spin: true };
  } else if (isDueDiligenceStage(currentStage)) {
    // 尽调合并阶段的专属子态
    primary =
      dd.phase === 'plan'
        ? { label: t('studio.planPending'), icon: Loader2, disabled: true }
        : ddBusy
          ? {
              label: t('studio.ddRunningBtn', { done: ddDone, total: ddTotal, sub: ddRunSub }),
              icon: Loader2,
              disabled: true,
              spin: true,
            }
          : ddDone >= ddTotal
            ? next
              ? { label: t('studio.nextStep', { title: sTitle(next) }), icon: ArrowRight, disabled: false, onClick: () => void advanceStage() }
              : { label: t('studio.allDone'), icon: Check, disabled: true }
            : { label: t('studio.startDD'), icon: Play, disabled: false, onClick: () => void startDueDiligence() };
  } else {
    primary =
      curStatus === 'running'
        ? { label: t('studio.stageRunning', { title: curTitle }), icon: Loader2, disabled: true, spin: true }
        : curStatus === 'idle'
          ? { label: t('studio.startStage', { title: curTitle }), icon: Play, disabled: false, onClick: () => runStage(currentStage) }
          : next // ready 且有下一步
            ? { label: t('studio.nextStep', { title: sTitle(next) }), icon: ArrowRight, disabled: false, onClick: () => void advanceStage() }
            : { label: t('studio.allDone'), icon: Check, disabled: true };
  }

  // 一键全流程按钮：非最后阶段、且未在自动跑时可用
  const atLastStage = curIdx >= PIPELINE_STAGE_IDS.length - 1 && stageHasArtifact(currentStage);
  const showFullPipeline = !atLastStage;

  const onRowClick = (id: string, st: StageStatus) => {
    if (autoPipeline) return; // 自动全流程中不允许手动操作
    if (st === 'locked' || st === 'running') return;
    if (st === 'done') {
      setStageAction({ id, title: sTitle(id) }); // 已完成步骤 → 弹 A/B 选择
      return;
    }
    // 当前阶段：idle=开始；ready=重做（二次确认）
    if (st === 'idle') runStage(id);
    else if (st === 'ready' && confirm(t('studio.redoConfirm', { title: sTitle(id) }))) runStage(id);
  };
  // A：回退到该步骤并重新分析（走计划卡，后续步骤重新锁定）
  const doReanalyze = async (id: string) => {
    setStageAction(null);
    await gotoStage(id);
    runStage(id);
  };
  // B：仅重新生成本步骤报告（就地续版本，不回退、不动下游）
  const doRegenerate = (id: string) => {
    setStageAction(null);
    void redoStage(id);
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
            {t('studio.tabFlow')}
          </button>
          <button
            onClick={() => setTab('outputs')}
            className={`flex-1 rounded-[9px] px-2 py-1.5 text-[12px] font-bold transition-all ${
              tab === 'outputs' ? 'ios26-segment-active' : 'text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-200'
            }`}
          >
            {t('studio.tabOutputs')}{outputCount > 0 ? ` (${outputCount})` : ''}
          </button>
        </div>
        {onCollapse && (
          <button
            type="button"
            onClick={onCollapse}
            title={t('studio.collapseRight')}
            aria-label={t('studio.collapseRight')}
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
            const rowTitle = sTitle(id);
            const st = stageStatus(index, id);
            const isActive = index === curIdx;
            const stepNumber = String(index + 1).padStart(2, '0');
            const title =
              st === 'done'
                ? t('studio.rowDone', { title: rowTitle })
                : st === 'locked'
                  ? t('studio.rowLocked', { title: rowTitle })
                  : st === 'ready'
                    ? t('studio.rowReady', { title: rowTitle })
                    : rowTitle;
            const ddSubtitle = ddBusy
              ? t('studio.ddProgress', { done: ddDone, total: ddTotal, sub: ddRunSub })
              : dd.phase === 'plan'
                ? t('studio.ddPlanPending')
                : ddDone >= ddTotal
                  ? t('studio.ddAllDone')
                  : t('studio.ddWaiting');
            return (
              <div key={id}>
              <button
                onClick={() => onRowClick(id, st)}
                aria-current={isActive ? 'step' : undefined}
                title={title}
                disabled={st === 'locked' || st === 'running' || autoPipeline}
                className={`group relative grid w-full grid-cols-[40px_1fr] gap-2.5 px-2.5 py-2.5 text-left transition-all ${
                  isActive
                    ? 'bg-black/[0.04] dark:bg-white/10'
                    : st === 'done'
                      ? 'bg-white/40 dark:bg-white/8 hover:bg-black/[0.03] dark:hover:bg-white/10'
                      : 'bg-white/20 dark:bg-white/6'
                } ${st === 'locked' ? 'opacity-45' : ''} disabled:cursor-not-allowed`}
              >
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
                  <span className="block truncate text-[12px] font-bold leading-tight text-[var(--ios26-text)]">{rowTitle}</span>
                  <p className="mt-0.5 truncate text-[10px] leading-4 text-neutral-500 dark:text-neutral-300/90">
                    {isDueDiligenceStage(id) && isActive
                      ? ddSubtitle
                      : st === 'running' ? t('studio.subResearching') : st === 'done' ? t('studio.done') : isActive && st === 'ready' ? t('studio.subReady') : isActive && st === 'idle' ? t('studio.subIdle') : st === 'locked' ? t('studio.subLocked') : ''}
                  </p>
                </div>
                {isActive && st === 'ready' && !isDueDiligenceStage(id) && (
                  <RotateCcw
                    size={13}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 opacity-0 transition-opacity group-hover:opacity-100"
                  />
                )}
              </button>
              {/* 尽调合并阶段：当前阶段时展开 5 个子行（实时状态 / 完成后可单独重做） */}
              {isDueDiligenceStage(id) && isActive && (
                <div className="ml-[26px] border-l border-black/12 pl-3 dark:border-white/22">
                  {DUE_DILIGENCE_SUBSTEPS.map((sub) => {
                    const sst = ddSubStatus(sub.agentId);
                    return (
                      <button
                        key={sub.id}
                        onClick={() => {
                          if (autoPipeline || sst !== 'done') return;
                          if (confirm(t('studio.subRedoConfirm', { title: t('ddsub.' + sub.id) }))) void redoDueDiligenceExpert(sub.agentId);
                        }}
                        disabled={autoPipeline || sst !== 'done'}
                        title={sst === 'done' ? t('studio.subRedoTitle', { title: t('ddsub.' + sub.id) }) : t('ddsub.' + sub.id)}
                        className="group flex w-full items-center gap-2 py-1.5 pl-1 pr-2 text-left disabled:cursor-default"
                      >
                        <span className="flex h-4 w-4 flex-shrink-0 items-center justify-center">
                          {sst === 'running' ? (
                            <Loader2 size={12} className="animate-spin text-black dark:text-white" />
                          ) : sst === 'done' ? (
                            <Check size={12} strokeWidth={3} className="text-emerald-600 dark:text-emerald-400" />
                          ) : (
                            <CircleDot size={11} className="text-neutral-300 dark:text-neutral-600" />
                          )}
                        </span>
                        <span className={`flex-1 truncate text-[11px] font-semibold ${sst === 'idle' ? 'text-neutral-400 dark:text-neutral-500' : 'text-[var(--ios26-text)]'}`}>
                          {t('ddsub.' + sub.id)}
                        </span>
                        <span className="text-[9px] text-neutral-400">
                          {sst === 'running' ? t('studio.subRunning') : sst === 'done' ? t('studio.done') : t('studio.subWait')}
                        </span>
                        {sst === 'done' && !autoPipeline && (
                          <RotateCcw size={11} className="text-neutral-400 opacity-0 transition-opacity group-hover:opacity-100" />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
              </div>
            );
          })}
        </div>
      </div>

      {/* 主行动按钮：固定流程底部常驻 */}
      <div className="space-y-1.5 border-t border-black/5 px-3 py-2.5 dark:border-white/12">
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
        {/* 第二行：运行中→停止 / 一键全流程 */}
        {autoPipeline ? (
          <button
            onClick={() => void stopFullPipeline()}
            className="ios26-chip flex h-8 w-full items-center justify-center gap-1.5 rounded-[12px] text-[12px] font-bold text-red-600 dark:text-red-400"
          >
            <Square size={12} /> {t('studio.stopFull')}
          </button>
        ) : busy ? (
          <button
            onClick={() => void stopRun()}
            title={t('studio.stopRunTitle')}
            className="ios26-chip flex h-8 w-full items-center justify-center gap-1.5 rounded-[12px] text-[12px] font-bold text-red-600 dark:text-red-400"
          >
            <Square size={12} /> {t('studio.stopStage')}
          </button>
        ) : (
          showFullPipeline && (
            <button
              onClick={() => {
                if (confirm(t('studio.fullConfirm'))) void startFullPipeline();
              }}
              className="ios26-chip flex h-8 w-full items-center justify-center gap-1.5 rounded-[12px] text-[12px] font-bold"
            >
              <Zap size={12} /> {t('studio.fullBtn')}
            </button>
          )
        )}
      </div>
      </>
      )}

      {/* 产出物 Tab */}
      {tab === 'outputs' && (
      <div className="flex-1 overflow-y-auto custom-scrollbar px-4 py-3">
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-[17px] font-black leading-6 text-[var(--ios26-text)]">{t('studio.outputsTitle')}</h3>
          {reports.some((r) => r.status === 'ready') && projectId && (
            <div className="relative">
              <button
                onClick={() => setExpOpen((v) => !v)}
                className="ios26-chip flex items-center gap-1 rounded-[10px] px-2 py-1 text-[11px] font-bold"
              >
                <Download size={12} /> {t('studio.exportAll')}
              </button>
              {expOpen && (
                <div className="ios26-menu absolute right-0 top-8 z-50 w-28 overflow-hidden rounded-[12px] py-1">
                  {(['word', 'pdf', 'ppt'] as const).map((f) => (
                    <button
                      key={f}
                      onClick={() => { setExpOpen(false); void client.exportBundle(projectId, f); }}
                      className="flex w-full px-3 py-2 text-left text-xs font-semibold text-[var(--ios26-text)] hover:bg-black/[0.05] dark:hover:bg-white/10"
                    >
                      {f === 'word' ? t('studio.exportWord') : f === 'pdf' ? t('studio.exportPdf') : t('studio.exportPpt')}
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
              {t('studio.noOutputs')}
              <br />
              {t('studio.noOutputsHint')}
            </div>
          )}
        </div>
      </div>
      )}

      {/* 已完成步骤点击：A 回退重析 / B 仅重出报告 */}
      {stageAction && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm"
          onClick={() => setStageAction(null)}
        >
          <div className="ios26-card w-full max-w-sm rounded-[22px] p-5" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-base font-black text-[var(--ios26-text)]">{t('studio.stageActionTitle', { title: stageAction.title })}</h3>
            <p className="mt-1 text-xs text-[var(--ios26-muted)]">{t('studio.stageActionSub')}</p>
            <div className="mt-4 space-y-2.5">
              <button
                onClick={() => void doReanalyze(stageAction.id)}
                className="w-full rounded-[14px] border border-black/10 p-3 text-left transition-colors hover:bg-black/[0.03] dark:border-white/12 dark:hover:bg-white/[0.04]"
              >
                <div className="text-sm font-bold text-[var(--ios26-text)]">{t('studio.optAReanalyze')}</div>
                <div className="mt-0.5 text-[11px] leading-relaxed text-[var(--ios26-muted)]">{t('studio.optADesc')}</div>
              </button>
              <button
                onClick={() => doRegenerate(stageAction.id)}
                className="w-full rounded-[14px] border border-black/10 p-3 text-left transition-colors hover:bg-black/[0.03] dark:border-white/12 dark:hover:bg-white/[0.04]"
              >
                <div className="text-sm font-bold text-[var(--ios26-text)]">{t('studio.optBRegen')}</div>
                <div className="mt-0.5 text-[11px] leading-relaxed text-[var(--ios26-muted)]">{t('studio.optBDesc1')}<span className="text-[var(--ios26-text)]">{t('studio.optBEmphasis')}</span>{t('studio.optBDesc2')}</div>
              </button>
            </div>
            <div className="mt-3 flex justify-end">
              <button onClick={() => setStageAction(null)} className="ios26-chip rounded-[11px] px-3 py-1.5 text-xs font-bold text-neutral-500 hover:bg-black/5">
                {t('common.cancel')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ReportRow({ report, onOpen }: { report: Report; onOpen: () => void }) {
  const t = useT();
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
              title={report.isLatest ? t('studio.latestVer') : t('studio.histVer')}
            >
              v{report.version}{report.isLatest ? t('studio.latestSuffix') : ''}
            </span>
          )}
        </div>
        <p className="flex items-center gap-1 text-[10px] text-neutral-400 dark:text-neutral-300">
          {streaming ? (
            <>
              <Loader2 size={9} className="animate-spin" /> {t('studio.writing')}
            </>
          ) : report.totalScore != null ? (
            t('studio.scoreLabel', { score: report.totalScore })
          ) : (
            t('studio.done')
          )}
        </p>
      </div>
      <Eye size={14} className="text-neutral-300 group-hover:text-black dark:text-neutral-400 dark:group-hover:text-white" />
    </button>
  );
}

function DeliverableRow({ deliverable }: { deliverable: Deliverable }) {
  const t = useT();
  const generating = deliverable.status === 'generating';
  return (
    <div className="flex items-center gap-2.5 border-b border-black/8 px-2.5 py-2.5 last:border-b-0 dark:border-white/12">
      <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-[10px] bg-neutral-100 text-black">
        {deliverable.kind === 'ppt' ? <Presentation size={16} /> : <FileText size={16} />}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs font-bold text-[var(--ios26-text)]">{deliverable.name}</p>
        <p className="text-[10px] text-neutral-400 dark:text-neutral-300">
          {generating ? t('studio.generating', { progress: deliverable.progress }) : deliverable.updatedAt}
        </p>
      </div>
      {generating ? (
        <Loader2 size={14} className="animate-spin text-black dark:text-white" />
      ) : (
        <button
          onClick={() => client.downloadDeliverable(deliverable.projectId, deliverable.id, deliverable.name)}
          title={t('common.download')}
          className="text-neutral-300 hover:text-black dark:text-neutral-300 dark:hover:text-white"
        >
          <Download size={14} />
        </button>
      )}
    </div>
  );
}
