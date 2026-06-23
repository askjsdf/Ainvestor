import { useEffect, useState } from 'react';
import { Loader2, ScanSearch, Plus, Trash2, X, ArrowRight, RefreshCw } from 'lucide-react';
import { AGENTS } from '@ainvestor/shared';
import { agentAvatar } from '@/lib/avatar';
import { useWorkstationStore } from '@/store/workstationStore';
import { ThinkingBlocks } from '@/components/ResearchThinking';

/**
 * Deep research 计划卡（内联在对话流里，非弹窗）。
 * phase: planning(规划中) → plan(计划卡, 可编辑/确认/重规划) → running(实时调研过程)。
 */
export function ResearchInlineCard() {
  const research = useWorkstationStore((s) => s.research);
  const setResearchPlan = useWorkstationStore((s) => s.setResearchPlan);
  const confirmResearch = useWorkstationStore((s) => s.confirmResearch);
  const replanResearch = useWorkstationStore((s) => s.replanResearch);
  const cancelResearch = useWorkstationStore((s) => s.cancelResearch);

  const [steps, setSteps] = useState<{ id: number; dimension?: string; question: string; why?: string }[]>([]);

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
  const replan = () => {
    const note = prompt('想怎么调整这个研究计划？（留空＝让 AI 重新规划）')?.trim();
    void replanResearch(note || undefined);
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
              {agent ? `${agent.nickname} · ` : ''}{research.title || '深度研究'}
            </p>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
              {planning ? `${agent ? agent.nickname : 'AI'} 正在制定研究计划…` : running ? '深度调研进行中…' : '研究计划 · 可编辑后点开始'}
            </p>
          </div>
          {!running && (
            <button onClick={cancelResearch} title="取消" className="ios26-icon-button rounded-[9px] p-1">
              <X size={14} />
            </button>
          )}
        </div>

        <div className="px-3.5 py-3">
          {/* 计划态：可编辑步骤 */}
          {research.phase === 'plan' && research.plan && (
            <div className="space-y-2">
              <p className="text-[11px] font-bold text-neutral-500 dark:text-neutral-400">研究步骤（AI 将逐条调研，可增删/编辑）</p>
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
                    title="删除"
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
                <Plus size={12} /> 添加步骤
              </button>
            </div>
          )}

          {/* 规划中 / 调研中：Gemini 式思考过程（叙事块 + 来源胶囊） */}
          {(planning || running) && (
            <div className="space-y-3">
              <ThinkingBlocks blocks={research.thinking} />
              {planning && (
                <div className="flex items-center gap-2 text-[12px] text-neutral-500 dark:text-neutral-400">
                  <Loader2 size={14} className="animate-spin" /> AI 正在制定研究计划…
                </div>
              )}
              {running && (
                <div className="flex items-center gap-2 pt-0.5 text-[11px] text-neutral-400">
                  <Loader2 size={12} className="animate-spin" />
                  {research.thinking.length === 0 ? '启动深度调研…' : '调研中…完成后报告会出现在右侧产出物'}
                </div>
              )}
            </div>
          )}
        </div>

        {/* 脚：计划态操作 */}
        {research.phase === 'plan' && (
          <div className="flex items-center justify-end gap-2 border-t border-black/8 px-3.5 py-2.5 dark:border-white/12">
            <button onClick={replan} className="ios26-chip flex items-center gap-1.5 rounded-[10px] px-2.5 py-1.5 text-[12px] font-bold">
              <RefreshCw size={12} /> 重新规划
            </button>
            <button onClick={start} className="ios26-primary flex items-center gap-1.5 rounded-[10px] px-3.5 py-1.5 text-[12px] font-bold">
              开始研究 <ArrowRight size={13} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
