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

const stripEnglishRole = (value: string) => value.split('（')[0];

// ─── 每个 Agent 的差异化轮播文案 ─────────────────────────────────────────────

const CAROUSEL: Partial<Record<AgentId, string[]>> = {
  preliminary_screening: [
    '正在解读商业计划书…',
    '梳理业务核心逻辑…',
    '评估赛道市场天花板…',
    '核查创始团队背景…',
    '整合 12 个维度评分…',
    '撰写初筛评估报告…',
  ],
  tech_savvy_master: [
    '扫描核心技术架构…',
    '检索相关专利数据库…',
    '评估技术实现壁垒…',
    '分析竞品技术差异…',
    '核验技术路线可行性…',
    '撰写技术调研报告…',
  ],
  business_analyst: [
    '解构产品商业模式…',
    '分析用户获取路径…',
    '核算单位经济模型…',
    '评估变现逻辑可持续性…',
    '建立增长假设框架…',
    '撰写商业模式报告…',
  ],
  market_researcher: [
    '调研行业整体规模…',
    '扫描主要竞争格局…',
    '分析市场进入门槛…',
    '锚定目标客户画像…',
    '评估市场时机窗口…',
    '撰写市场调研报告…',
  ],
  legal_expert: [
    '核查公司股权结构…',
    '审查知识产权状况…',
    '分析监管政策风险…',
    '评估劳动合规情况…',
    '检视关键合同条款…',
    '撰写法务调研报告…',
  ],
  financial_analyst: [
    '解析历史财务报表…',
    '评估现金流与 Runway…',
    '核算 LTV 与 CAC 比值…',
    '建立收入增长预测模型…',
    '分析融资估值合理性…',
    '撰写财务调研报告…',
  ],
  investment_analyst: [
    '汇总各专家尽调结论…',
    '交叉验证核心投资假设…',
    '评估综合投资价值…',
    '测算目标回报倍数…',
    '对比行业可比案例…',
    '撰写可投性分析报告…',
  ],
  devils_advocate: [
    '梳理项目核心风险点…',
    '推演市场失速路径…',
    '挑战乐观增长假设…',
    '寻找团队执行弱点…',
    '探寻监管叙事漏洞…',
    '撰写风险质疑报告…',
  ],
  investment_manager: [
    '综合审阅全部尽调材料…',
    '召集投委会议题讨论…',
    '评估各派意见分歧…',
    '权衡投资利弊取舍…',
    '起草下一步计划建议…',
    '撰写投资分析与建议书…',
  ],
  investment_director: [
    '统筹协调分析任务…',
    '分配专项工作指令…',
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
  const agent = AGENTS[agentId];
  const texts = CAROUSEL[agentId] ?? ['分析中…', '撰写报告…'];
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
            {agent.nickname}
          </span>
          <span className="inline-flex items-center rounded-[9px] border border-black/10 px-2 py-0.5 text-[10px] font-medium text-[var(--ios26-muted)] dark:border-white/15">
            {stripEnglishRole(agent.roleCh)}
          </span>
        </div>

        {/* ── 工作中卡片 ── */}
        {status === 'working' && (
          <div className="ios26-card-subtle rounded-[16px] rounded-tl-[5px] px-3.5 py-3">
            <div className="mb-2 flex items-center gap-2">
              <Loader2 size={12} className="animate-spin flex-shrink-0 text-black dark:text-white" />
              <span className="text-xs font-semibold text-[var(--ios26-text)]">正在撰写报告</span>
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
              <span className="text-xs font-medium">分析失败，请重试该工作流</span>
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
                    综合评分{' '}
                    <span className="text-[var(--ios26-text)]">{Math.round(report.totalScore)}</span> 分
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
