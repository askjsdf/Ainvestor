import {
  FileText,
  Presentation,
  Sparkles,
  Loader2,
  PanelRightClose,
  Download,
  Eye,
  Check,
} from 'lucide-react';
import { WORKFLOWS, type Deliverable, type Report } from '@ainvestor/shared';
import { useWorkstationStore } from '@/store/workstationStore';
import { client } from '@/services';
import { useMemo, useState } from 'react';

const PRIMARY_WORKFLOW_IDS = [
  'preliminary_screening',
  'due_diligence',
  'investment_analysis',
  'devils_advocate',
  'ic_decision',
  'gen_memo',
];

interface Props {
  onOpenReport: (report: Report) => void;
  onCollapse?: () => void;
}

export function StudioPanel({ onOpenReport, onCollapse }: Props) {
  const run = useWorkstationStore((s) => s.run);
  const reports = useWorkstationStore((s) => s.reports);
  const deliverables = useWorkstationStore((s) => s.deliverables);
  const startWorkflow = useWorkstationStore((s) => s.startWorkflow);
  const projectId = useWorkstationStore((s) => s.projectId);
  const [expOpen, setExpOpen] = useState(false);

  const { completed, running, currentWorkflowId } = useMemo(() => {
    const completed = new Set<string>();
    const running = new Set<string>();
    let currentWorkflowId: string | null = null;
    for (const n of run?.nodes ?? []) {
      if (n.status === 'completed') completed.add(n.workflowId);
      if (n.status === 'running') {
        running.add(n.workflowId);
        currentWorkflowId = n.workflowId;
      }
    }
    if (!currentWorkflowId) {
      currentWorkflowId = [...PRIMARY_WORKFLOW_IDS].reverse().find((id) => completed.has(id)) ?? 'investment_analysis';
    }
    return { completed, running, currentWorkflowId };
  }, [run]);

  const primaryWorkflows = WORKFLOWS.filter((w) => PRIMARY_WORKFLOW_IDS.includes(w.id));
  const runningWorkflow = primaryWorkflows.find((w) => running.has(w.id));
  const nextWorkflow = runningWorkflow ?? primaryWorkflows.find((w) => !completed.has(w.id));
  const continueLabel = runningWorkflow
    ? `正在进行：${runningWorkflow.title}`
    : nextWorkflow
      ? `继续流程：${nextWorkflow.title}`
      : '流程已完成';

  return (
    <div className="ios26-sidebar flex h-full w-full flex-col rounded-[14px]">
      {/* 固定流程 */}
      <div className="border-b border-black/5 px-4 py-3 dark:border-white/12">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <h3 className="text-[17px] font-black leading-6 text-[var(--ios26-text)]">固定流程</h3>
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
        <div className="space-y-0">
          {primaryWorkflows.map((w, index) => {
            const isDone = completed.has(w.id);
            const isRunning = running.has(w.id);
            const isActive = currentWorkflowId === w.id;
            const stepNumber = String(index + 1).padStart(2, '0');
            return (
              <button
                key={w.id}
                onClick={() => {
                  if (isRunning) return;
                  // 已完成步骤需二次确认才重跑，避免误点覆盖产出
                  if (isDone && !confirm(`「${w.title}」已完成，确定要重新运行吗？`)) return;
                  startWorkflow(w.id);
                }}
                aria-current={isActive ? 'step' : undefined}
                title={isDone ? `${w.title}（已完成，点击可重跑）` : w.desc}
                disabled={isRunning}
                className={`group relative grid w-full grid-cols-[40px_1fr] gap-2.5 px-2.5 py-2.5 text-left transition-all ${
                  isActive
                    ? 'bg-black/[0.04] dark:bg-white/10'
                    : isDone
                      ? 'bg-white/40 dark:bg-white/8'
                      : 'bg-white/20 dark:bg-white/6 hover:bg-black/[0.03] dark:hover:bg-white/10'
                } disabled:cursor-not-allowed disabled:opacity-70`}
              >
                {index < primaryWorkflows.length - 1 && (
                  <span className="absolute left-[30px] top-11 h-[calc(100%-8px)] w-px bg-black/12 dark:bg-white/22" />
                )}
                <div
                  className={`relative z-10 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full border text-[10px] font-black tabular-nums ${
                    isActive
                      ? 'border-black bg-black text-white shadow-[0_8px_18px_rgba(0,0,0,.22)] dark:border-white dark:bg-white dark:text-black'
                      : isDone
                        ? 'border-black/20 bg-neutral-900 text-white dark:border-white/30 dark:bg-white/18 dark:text-white'
                        : 'border-black/10 bg-white/65 text-neutral-500 dark:border-white/16 dark:bg-white/10 dark:text-neutral-300'
                  }`}
                >
                  {isRunning ? (
                    <Loader2 size={13} className="animate-spin" />
                  ) : isDone ? (
                    <Check size={14} strokeWidth={3} />
                  ) : (
                    stepNumber
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <span className="block truncate text-[12px] font-bold leading-tight text-[var(--ios26-text)]">{w.title}</span>
                  <p className="mt-0.5 truncate text-[10px] leading-4 text-neutral-500 dark:text-neutral-300/90">{w.desc}</p>
                </div>
              </button>
            );
          })}
        </div>

        <button
          onClick={() => {
            if (!nextWorkflow || runningWorkflow) return;
            startWorkflow(nextWorkflow.id);
          }}
          disabled={!nextWorkflow || !!runningWorkflow}
          className="ios26-primary mt-3 flex h-9 w-full items-center justify-center gap-1.5 rounded-[13px] text-[12px] font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-60"
        >
          {runningWorkflow ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
          <span className="truncate">{continueLabel}</span>
        </button>
      </div>

      {/* 产出物 */}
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
              点击上方流程或与投资总监对话开始
            </div>
          )}
        </div>
      </div>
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
