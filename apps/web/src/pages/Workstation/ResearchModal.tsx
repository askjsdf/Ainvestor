import { useEffect, useState } from 'react';
import { Loader2, ScanSearch, Plus, Trash2, X, ArrowRight, RefreshCw, Layers, Check, Square } from 'lucide-react';
import { AGENTS, type AgentId } from '@ainvestor/shared';
import { agentAvatar } from '@/lib/avatar';
import { useWorkstationStore } from '@/store/workstationStore';
import { ThinkingBlocks } from '@/components/ResearchThinking';
import { useT } from '@/i18n';

/** 站内「重新规划」弹窗（替代浏览器原生 prompt）。留空＝让 AI 直接重规划。 */
function ReplanDialog({ hint, onClose, onSubmit }: { hint: string; onClose: () => void; onSubmit: (note?: string) => void }) {
  const t = useT();
  const [note, setNote] = useState('');
  const submit = () => onSubmit(note.trim() || undefined);
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/30 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="ios26-card w-full max-w-md overflow-hidden rounded-[18px]" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-black/5 px-4 py-3 dark:border-white/10">
          <h3 className="text-[14px] font-black text-[var(--ios26-text)]">{t('research.replan')}</h3>
          <button onClick={onClose} className="ios26-icon-button rounded-[10px] p-1.5 text-neutral-400"><X size={15} /></button>
        </div>
        <div className="px-4 py-3.5">
          <p className="mb-2 text-[12px] text-[var(--ios26-muted)]">{hint}</p>
          <textarea
            autoFocus
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit(); }}
            rows={3}
            placeholder={t('research.replanPlaceholder')}
            className="ios26-command w-full resize-none rounded-[12px] px-3 py-2 text-[13px] text-[var(--ios26-text)] outline-none placeholder:text-neutral-400"
          />
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-black/5 px-4 py-3 dark:border-white/10">
          <button onClick={onClose} className="ios26-chip rounded-[10px] px-3 py-1.5 text-[12px] font-bold text-neutral-500">{t('common.cancel')}</button>
          <button onClick={submit} className="ios26-primary flex items-center gap-1.5 rounded-[10px] px-3.5 py-1.5 text-[12px] font-bold">
            <RefreshCw size={12} /> {t('research.replan')}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Deep research 计划卡（内联在对话流里，非弹窗）。
 * phase: planning(规划中) → plan(计划卡, 可编辑/确认/重规划) → running(实时调研过程)。
 */
export function ResearchInlineCard() {
  const t = useT();
  const research = useWorkstationStore((s) => s.research);
  const setResearchPlan = useWorkstationStore((s) => s.setResearchPlan);
  const confirmResearch = useWorkstationStore((s) => s.confirmResearch);
  const replanResearch = useWorkstationStore((s) => s.replanResearch);
  const cancelResearch = useWorkstationStore((s) => s.cancelResearch);
  const stopRun = useWorkstationStore((s) => s.stopRun);

  const [steps, setSteps] = useState<{ id: number; dimension?: string; question: string; why?: string }[]>([]);
  const [replanOpen, setReplanOpen] = useState(false);

  useEffect(() => {
    if (research.plan) setSteps(research.plan.steps.map((s) => ({ ...s })));
  }, [research.plan]);

  if (research.phase === 'idle') return null;

  const planning = research.phase === 'planning';
  const running = research.phase === 'running';
  const agent = research.agentId ? AGENTS[research.agentId] : null;

  const start = () => {
    if (!research.plan) return;
    const clean = steps.filter((s) => s.question.trim());
    if (!clean.length) return;
    setResearchPlan({ ...research.plan, steps: clean });
    void confirmResearch();
  };

  return (
    <div className="flex justify-start gap-2.5">
      {agent ? (
        <img
          src={agentAvatar(agent.avatarSeed)}
          className="mt-0.5 h-7 w-7 flex-shrink-0 rounded-full bg-white object-contain"
          style={{ filter: 'grayscale(0.35) saturate(0.35) contrast(0.9)', boxShadow: `0 0 0 1px ${agent.color}33` }}
        />
      ) : (
        <div className="mt-0.5 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-black text-white dark:bg-white dark:text-black">
          <ScanSearch size={14} />
        </div>
      )}
      <div className="ios26-card w-full max-w-[88%] overflow-hidden rounded-[16px] rounded-tl-[5px]">
        {/* 头 */}
        <div className="flex items-center gap-2 border-b border-black/8 px-3.5 py-2.5 dark:border-white/12">
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-black text-[var(--ios26-text)]">
              {agent && research.agentId ? `${t('agent.' + research.agentId)} · ` : ''}{research.title || t('research.deepResearch')}
            </p>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
              {planning ? t('research.planningBy', { name: agent && research.agentId ? t('agent.' + research.agentId) : 'AI' }) : running ? t('research.researching') : t('research.planReady')}
            </p>
          </div>
          {running ? (
            <button onClick={() => void stopRun()} title={t('research.stopResearch')}
              className="ios26-icon-button rounded-[9px] p-1 text-red-600 dark:text-red-400">
              <Square size={14} />
            </button>
          ) : (
            <button onClick={cancelResearch} title={t('common.cancel')} className="ios26-icon-button rounded-[9px] p-1">
              <X size={14} />
            </button>
          )}
        </div>

        <div className="px-3.5 py-3">
          {/* 计划态：可编辑步骤 */}
          {research.phase === 'plan' && research.plan && (
            <div className="space-y-2">
              <p className="text-[11px] font-bold text-neutral-500 dark:text-neutral-400">{t('research.steps')}</p>
              {steps.map((s, i) => (
                <div key={s.id} className="ios26-card-subtle flex gap-2 rounded-[10px] p-2">
                  <span className="mt-1 flex h-4.5 w-4.5 flex-shrink-0 items-center justify-center rounded-full bg-black/8 text-[10px] font-black tabular-nums dark:bg-white/12">
                    {i + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    {s.dimension && <p className="mb-0.5 px-1 text-[11px] font-bold text-[var(--ios26-text)]">{s.dimension}</p>}
                    <textarea
                      value={s.question}
                      onChange={(e) => setSteps((arr) => arr.map((x) => (x.id === s.id ? { ...x, question: e.target.value } : x)))}
                      rows={2}
                      className="ios26-input w-full resize-none rounded-[7px] px-2 py-1 text-[12px] leading-snug"
                    />
                    {s.why && <p className="mt-0.5 px-1 text-[10px] text-neutral-400">{s.why}</p>}
                  </div>
                  <button
                    onClick={() => setSteps((arr) => arr.filter((x) => x.id !== s.id))}
                    title={t('research.delete')}
                    className="ios26-icon-button h-6 w-6 flex-shrink-0 rounded-[7px]"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
              <button
                onClick={() => setSteps((arr) => [...arr, { id: Math.max(0, ...arr.map((x) => x.id)) + 1, question: '' }])}
                className="ios26-chip flex items-center gap-1 rounded-[9px] px-2 py-1 text-[11px] font-bold"
              >
                <Plus size={12} /> {t('research.addStep')}
              </button>
            </div>
          )}

          {/* 规划中 / 调研中：Gemini 式思考过程（叙事块 + 来源胶囊） */}
          {(planning || running) && (
            <div className="space-y-3">
              <ThinkingBlocks blocks={research.thinking} />
              {planning && (
                <div className="flex items-center gap-2 text-[12px] text-neutral-500 dark:text-neutral-400">
                  <Loader2 size={14} className="animate-spin" /> {t('research.planningGeneric')}
                </div>
              )}
              {running && (
                <div className="flex items-center gap-2 pt-0.5 text-[11px] text-neutral-400">
                  <Loader2 size={12} className="animate-spin" />
                  {research.thinking.length === 0 ? t('research.starting') : t('research.researchingHint')}
                </div>
              )}
            </div>
          )}
        </div>

        {/* 脚：计划态操作 */}
        {research.phase === 'plan' && (
          <div className="flex items-center justify-end gap-2 border-t border-black/8 px-3.5 py-2.5 dark:border-white/12">
            <button onClick={() => setReplanOpen(true)} className="ios26-chip flex items-center gap-1.5 rounded-[10px] px-2.5 py-1.5 text-[12px] font-bold">
              <RefreshCw size={12} /> {t('research.replan')}
            </button>
            <button onClick={start} className="ios26-primary flex items-center gap-1.5 rounded-[10px] px-3.5 py-1.5 text-[12px] font-bold">
              {t('research.startResearch')} <ArrowRight size={13} />
            </button>
          </div>
        )}
      </div>
      {replanOpen && (
        <ReplanDialog
          hint={t('research.replanHint1')}
          onClose={() => setReplanOpen(false)}
          onSubmit={(note) => { setReplanOpen(false); void replanResearch(note); }}
        />
      )}
    </div>
  );
}

/**
 * 深度尽调「5 Tab 计划卡」：5 位专家的研究计划合并在一张卡里，切 Tab 审阅/编辑，
 * 一个「开始尽调」按钮顺序连跑 5 份报告。
 */
export function DueDiligenceInlineCard() {
  const t = useT();
  const dd = useWorkstationStore((s) => s.dd);
  const setDueDiligencePlan = useWorkstationStore((s) => s.setDueDiligencePlan);
  const confirmDueDiligence = useWorkstationStore((s) => s.confirmDueDiligence);
  const replanDueDiligence = useWorkstationStore((s) => s.replanDueDiligence);
  const cancelDueDiligence = useWorkstationStore((s) => s.cancelDueDiligence);
  const stopRun = useWorkstationStore((s) => s.stopRun);

  const [active, setActive] = useState(0);
  const [replanOpen, setReplanOpen] = useState(false);
  useEffect(() => {
    if (active >= dd.plans.length) setActive(0);
  }, [dd.plans.length, active]);

  if (dd.phase === 'idle') return null;

  const planning = dd.phase === 'planning';
  const running = dd.phase === 'running';
  const cur = dd.plans[active];
  const curAgent = cur ? AGENTS[cur.agentId] : null;
  const runningAgent = dd.runningAgentId ? AGENTS[dd.runningAgentId] : null;

  const editStep = (agentId: AgentId, id: number, question: string) => {
    const p = dd.plans.find((x) => x.agentId === agentId);
    if (!p) return;
    setDueDiligencePlan(agentId, { ...p.plan, steps: p.plan.steps.map((s) => (s.id === id ? { ...s, question } : s)) });
  };
  const delStep = (agentId: AgentId, id: number) => {
    const p = dd.plans.find((x) => x.agentId === agentId);
    if (!p) return;
    setDueDiligencePlan(agentId, { ...p.plan, steps: p.plan.steps.filter((s) => s.id !== id) });
  };
  const addStep = (agentId: AgentId) => {
    const p = dd.plans.find((x) => x.agentId === agentId);
    if (!p) return;
    const nid = Math.max(0, ...p.plan.steps.map((s) => s.id)) + 1;
    setDueDiligencePlan(agentId, { ...p.plan, steps: [...p.plan.steps, { id: nid, question: '' }] });
  };

  return (
    <div className="flex justify-start gap-2.5">
      <div className="mt-0.5 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-black text-white dark:bg-white dark:text-black">
        <Layers size={14} />
      </div>
      <div className="ios26-card w-full max-w-[88%] overflow-hidden rounded-[16px] rounded-tl-[5px]">
        {/* 头 */}
        <div className="flex items-center gap-2 border-b border-black/8 px-3.5 py-2.5 dark:border-white/12">
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-black text-[var(--ios26-text)]">{t('research.ddTitle')}</p>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
              {planning ? t('research.ddPlanning') : running ? (runningAgent && dd.runningAgentId ? t('research.agentResearching', { name: t('agent.' + dd.runningAgentId) }) : t('research.researching')) : t('research.ddPlanReady')}
            </p>
          </div>
          {running ? (
            <button onClick={() => void stopRun()} title={t('research.stopDd')}
              className="ios26-icon-button rounded-[9px] p-1 text-red-600 dark:text-red-400">
              <Square size={14} />
            </button>
          ) : (
            <button onClick={cancelDueDiligence} title={t('common.cancel')} className="ios26-icon-button rounded-[9px] p-1">
              <X size={14} />
            </button>
          )}
        </div>

        {/* Tab 头 */}
        {dd.phase === 'plan' && dd.plans.length > 0 && (
          <div className="flex gap-1 overflow-x-auto border-b border-black/8 px-2.5 py-2 dark:border-white/12">
            {dd.plans.map((p, i) => {
              const a = AGENTS[p.agentId];
              return (
                <button
                  key={p.agentId}
                  onClick={() => setActive(i)}
                  className={`flex-shrink-0 rounded-[9px] px-2.5 py-1 text-[11px] font-bold transition-all ${
                    i === active
                      ? 'bg-black text-white dark:bg-white dark:text-black'
                      : 'ios26-chip text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100'
                  }`}
                  title={a?.duty}
                >
                  {p.title}
                </button>
              );
            })}
          </div>
        )}

        <div className="px-3.5 py-3">
          {dd.phase === 'plan' && cur && (
            <div className="space-y-2">
              {curAgent && (
                <div className="flex items-center gap-1.5 px-0.5">
                  <img
                    src={agentAvatar(curAgent.avatarSeed)}
                    className="h-5 w-5 rounded-full bg-white object-contain"
                    style={{ boxShadow: `0 0 0 1px ${curAgent.color}33` }}
                  />
                  <span className="text-[11px] font-bold text-neutral-600 dark:text-neutral-300">{t('agent.' + cur.agentId)}</span>
                  <span className="text-[10px] text-neutral-400">{t('research.directionEditable')}</span>
                </div>
              )}
              {cur.plan.steps.map((s, i) => (
                <div key={s.id} className="ios26-card-subtle flex gap-2 rounded-[10px] p-2">
                  <span className="mt-1 flex h-4.5 w-4.5 flex-shrink-0 items-center justify-center rounded-full bg-black/8 text-[10px] font-black tabular-nums dark:bg-white/12">
                    {i + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    {s.dimension && <p className="mb-0.5 px-1 text-[11px] font-bold text-[var(--ios26-text)]">{s.dimension}</p>}
                    <textarea
                      value={s.question ?? ''}
                      onChange={(e) => editStep(cur.agentId, s.id, e.target.value)}
                      rows={2}
                      className="ios26-input w-full resize-none rounded-[7px] px-2 py-1 text-[12px] leading-snug"
                    />
                    {s.why && <p className="mt-0.5 px-1 text-[10px] text-neutral-400">{s.why}</p>}
                  </div>
                  <button
                    onClick={() => delStep(cur.agentId, s.id)}
                    title={t('research.delete')}
                    className="ios26-icon-button h-6 w-6 flex-shrink-0 rounded-[7px]"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
              <button
                onClick={() => addStep(cur.agentId)}
                className="ios26-chip flex items-center gap-1 rounded-[9px] px-2 py-1 text-[11px] font-bold"
              >
                <Plus size={12} /> {t('research.addStep')}
              </button>
            </div>
          )}

          {planning && (
            <div className="flex items-center gap-2 text-[12px] text-neutral-500 dark:text-neutral-400">
              <Loader2 size={14} className="animate-spin" />
              {t('research.ddPlanningGeneric')}
            </div>
          )}

          {running && (
            <div className="space-y-3">
              {/* 当前正在跑的专家 */}
              {runningAgent && (
                <div className="flex items-center gap-1.5 px-0.5">
                  <img
                    src={agentAvatar(runningAgent.avatarSeed)}
                    className="h-5 w-5 rounded-full bg-white object-contain"
                    style={{ boxShadow: `0 0 0 1px ${runningAgent.color}33` }}
                  />
                  <span className="text-[11px] font-bold text-neutral-600 dark:text-neutral-300">{dd.runningAgentId ? t('agent.' + dd.runningAgentId) : ''}</span>
                  <span className="flex items-center gap-1 text-[10px] text-neutral-400">
                    <Loader2 size={10} className="animate-spin" /> {t('research.researchingShort')}
                  </span>
                </div>
              )}
              <ThinkingBlocks blocks={dd.thinking} />
              <div className="flex items-center gap-2 pt-0.5 text-[11px] text-neutral-400">
                <Loader2 size={12} className="animate-spin" />
                {dd.thinking.length === 0 ? t('research.starting') : t('research.ddResearchingHint')}
              </div>
            </div>
          )}
        </div>

        {/* 脚：计划态操作 */}
        {dd.phase === 'plan' && (
          <div className="flex items-center justify-end gap-2 border-t border-black/8 px-3.5 py-2.5 dark:border-white/12">
            <button onClick={() => setReplanOpen(true)} className="ios26-chip flex items-center gap-1.5 rounded-[10px] px-2.5 py-1.5 text-[12px] font-bold">
              <RefreshCw size={12} /> {t('research.replan')}
            </button>
            <button onClick={() => void confirmDueDiligence()} className="ios26-primary flex items-center gap-1.5 rounded-[10px] px-3.5 py-1.5 text-[12px] font-bold">
              <Check size={13} /> {t('research.startDd')}
            </button>
          </div>
        )}
      </div>
      {replanOpen && (
        <ReplanDialog
          hint={t('research.replanHint2')}
          onClose={() => setReplanOpen(false)}
          onSubmit={(note) => { setReplanOpen(false); void replanDueDiligence(note); }}
        />
      )}
    </div>
  );
}
