/**
 * AgentWorkCard — 在聊天流里展示 Agent 工作状态。
 * working：轮播文案 + 进度点（每个 agent 差异化文案反映其分析思路）
 * ready：可点击的报告卡片（标题 + 评分 + 结论摘要）
 * error：失败提示
 */
import { useEffect, useState } from 'react';
import { Loader2, FileText, ChevronRight, AlertCircle } from 'lucide-react';
import { AGENTS, type AgentId, type Report } from '@ainvestor/shared';
import { agentAvatar } from '@/lib/avatar';
import { useT } from '@/i18n';

// ─── 每个 Agent 的差异化轮播文案（i18n key，运行时经 t() 取词） ────────────────

const CAROUSEL: Partial<Record<AgentId, string[]>> = {
  preliminary_screening: [
    'chat.carousel.preliminary_screening.0',
    'chat.carousel.preliminary_screening.1',
    'chat.carousel.preliminary_screening.2',
    'chat.carousel.preliminary_screening.3',
    'chat.carousel.preliminary_screening.4',
    'chat.carousel.preliminary_screening.5',
  ],
  tech_savvy_master: [
    'chat.carousel.tech_savvy_master.0',
    'chat.carousel.tech_savvy_master.1',
    'chat.carousel.tech_savvy_master.2',
    'chat.carousel.tech_savvy_master.3',
    'chat.carousel.tech_savvy_master.4',
    'chat.carousel.tech_savvy_master.5',
  ],
  business_analyst: [
    'chat.carousel.business_analyst.0',
    'chat.carousel.business_analyst.1',
    'chat.carousel.business_analyst.2',
    'chat.carousel.business_analyst.3',
    'chat.carousel.business_analyst.4',
    'chat.carousel.business_analyst.5',
  ],
  market_researcher: [
    'chat.carousel.market_researcher.0',
    'chat.carousel.market_researcher.1',
    'chat.carousel.market_researcher.2',
    'chat.carousel.market_researcher.3',
    'chat.carousel.market_researcher.4',
    'chat.carousel.market_researcher.5',
  ],
  legal_expert: [
    'chat.carousel.legal_expert.0',
    'chat.carousel.legal_expert.1',
    'chat.carousel.legal_expert.2',
    'chat.carousel.legal_expert.3',
    'chat.carousel.legal_expert.4',
    'chat.carousel.legal_expert.5',
  ],
  financial_analyst: [
    'chat.carousel.financial_analyst.0',
    'chat.carousel.financial_analyst.1',
    'chat.carousel.financial_analyst.2',
    'chat.carousel.financial_analyst.3',
    'chat.carousel.financial_analyst.4',
    'chat.carousel.financial_analyst.5',
  ],
  investment_analyst: [
    'chat.carousel.investment_analyst.0',
    'chat.carousel.investment_analyst.1',
    'chat.carousel.investment_analyst.2',
    'chat.carousel.investment_analyst.3',
    'chat.carousel.investment_analyst.4',
    'chat.carousel.investment_analyst.5',
  ],
  devils_advocate: [
    'chat.carousel.devils_advocate.0',
    'chat.carousel.devils_advocate.1',
    'chat.carousel.devils_advocate.2',
    'chat.carousel.devils_advocate.3',
    'chat.carousel.devils_advocate.4',
    'chat.carousel.devils_advocate.5',
  ],
  investment_manager: [
    'chat.carousel.investment_manager.0',
    'chat.carousel.investment_manager.1',
    'chat.carousel.investment_manager.2',
    'chat.carousel.investment_manager.3',
    'chat.carousel.investment_manager.4',
    'chat.carousel.investment_manager.5',
  ],
  investment_director: [
    'chat.carousel.investment_director.0',
    'chat.carousel.investment_director.1',
  ],
};

// ─── 组件 ────────────────────────────────────────────────────────────────────

interface Props {
  agentId: AgentId;
  status: 'working' | 'ready' | 'error';
  report?: Report;
  onOpenReport?: (r: Report) => void;
}

export function AgentWorkCard({ agentId, status, report, onOpenReport }: Props) {
  const t = useT();
  const agent = AGENTS[agentId];
  const texts = (CAROUSEL[agentId] ?? ['chat.carousel.default.0', 'chat.carousel.default.1']).map((k) => t(k));
  const [textIdx, setTextIdx] = useState(0);

  useEffect(() => {
    if (status !== 'working') return;
    const id = setInterval(() => setTextIdx((i) => (i + 1) % texts.length), 2200);
    return () => clearInterval(id);
  }, [status, texts.length]);

  if (!agent) return null;

  return (
    <div className="flex justify-start gap-2.5">
      <img
        src={agentAvatar(agent.avatarSeed)}
        className="mt-0.5 h-7 w-7 flex-shrink-0 rounded-full bg-white object-contain grayscale"
        style={{
          filter: 'saturate(0.35) contrast(0.9)',
          boxShadow: `0 0 0 1px ${agent.color}33`,
        }}
      />
      <div className="min-w-0 max-w-[80%]">
        {/* 姓名行 */}
        <div className="mb-1 flex items-center gap-1.5">
          <span className="text-xs font-bold text-[var(--ios26-text)]">
            {t('agent.' + agentId)}
          </span>
          <span className="inline-flex items-center rounded-[9px] border border-black/10 px-2 py-0.5 text-[10px] font-medium text-[var(--ios26-muted)] dark:border-white/15">
            {t('agent.' + agentId)}
          </span>
        </div>

        {/* ── 工作中卡片 ── */}
        {status === 'working' && (
          <div className="ios26-card-subtle rounded-[16px] rounded-tl-[5px] px-3.5 py-3">
            <div className="mb-2 flex items-center gap-2">
              <Loader2 size={12} className="animate-spin flex-shrink-0 text-black dark:text-white" />
              <span className="text-xs font-semibold text-[var(--ios26-text)]">{t('chat.writingReport')}</span>
            </div>
            {/* 轮播文字区 */}
            <div className="rounded-[11px] bg-neutral-100 px-3 py-2 dark:bg-white/10">
              <p
                key={textIdx}
                className="text-[11px] leading-relaxed text-[var(--ios26-muted)]"
                style={{ animation: 'fadeSlideIn 0.35s ease' }}
              >
                {texts[textIdx]}
              </p>
            </div>
            {/* 进度点 */}
            <div className="mt-2.5 flex items-center gap-1">
              {texts.map((_, i) => (
                <div
                  key={i}
                  className="rounded-full transition-all duration-500"
                  style={{
                    width: i === textIdx ? 14 : 4,
                    height: 4,
                    background: i === textIdx ? '#050505' : '#e5e5e5',
                  }}
                />
              ))}
            </div>
          </div>
        )}

        {/* ── 失败卡片 ── */}
        {status === 'error' && (
          <div className="rounded-[16px] rounded-tl-[5px] border border-red-100 bg-red-50 px-3.5 py-2.5">
            <div className="flex items-center gap-2 text-red-500">
              <AlertCircle size={12} />
              <span className="text-xs font-medium">{t('chat.analysisFailed')}</span>
            </div>
          </div>
        )}

        {/* ── 完成报告卡片 ── */}
        {status === 'ready' && report && (
          <button
            onClick={() => onOpenReport?.(report)}
            className="ios26-card group w-full rounded-[16px] rounded-tl-[5px] border border-black/5 p-3 text-left transition-all hover:border-black/15"
          >
            <div className="flex items-start gap-2.5">
              <div
                className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-[10px] bg-black text-white dark:bg-white dark:text-black"
              >
                <FileText size={15} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-bold text-[var(--ios26-text)]">{report.title}</p>
                {report.totalScore != null && (
                  <p className="mt-0.5 text-[10px] font-semibold text-[var(--ios26-muted)]">
                    {t('chat.overallScorePrefix')}{' '}
                    <span className="text-[var(--ios26-text)]">{Math.round(report.totalScore)}</span>{t('chat.overallScoreSuffix')}
                  </p>
                )}
                {report.conclusion && (
                  <p className="mt-1.5 line-clamp-2 text-[11px] leading-relaxed text-[var(--ios26-muted)]">
                    {report.conclusion}
                  </p>
                )}
              </div>
              <ChevronRight
                size={13}
                className="mt-1 flex-shrink-0 text-neutral-300 transition-colors group-hover:text-black"
              />
            </div>
          </button>
        )}
      </div>
    </div>
  );
}
