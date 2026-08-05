/**
 * 通用 deep research 引擎（plan-bounded）。
 * 三段可分别调用，以支持「计划卡 HITL」：
 *   planResearch    → 产出研究计划（推给用户确认）
 *   executeResearch → 按已确认计划跑有界工具循环（SDK maxSteps 多步工具调用 + 预算护栏）
 *   writeReport     → 基于调研发现按角色模版写作（带 [n] 引用 + 结构化评分）
 * 背景调查与全部报告角色复用同一引擎，差异只在 ResearchGoal 配置 + 注入的工具集。
 */
import { generateObject, generateText, type LanguageModelV1 } from 'ai';
import { z } from 'zod';
import type { RadarPoint, Report, ResearchThinkingBlock } from '@ainvestor/shared';
import { MODULE_KEYS } from '../overview/modules';
import { RefCollector } from './types';
import type {
  OnResearchStep,
  ResearchBudget,
  ResearchExecution,
  ResearchFinding,
  ResearchGoal,
  ResearchPlan,
  ResearchTool,
} from './types';

/** 去掉叙述里的引用标记，得到干净的"思考"文本（来源单独以胶囊展示，Gemini 风格） */
function stripMarks(s: string): string {
  return s.replace(/\[\d+\]/g, '').replace(/〔[^〕]*〕/g, '').replace(/【[^】]*】/g, '').replace(/\s{2,}/g, ' ').trim();
}

/** 重试包装：DeepSeek 偶发 JSON 解析失败（中文里吐 ASCII 引号），重试常能恢复 */
async function withRetry<T>(fn: () => Promise<T>, tries = 3): Promise<T> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
    }
  }
  throw last;
}

const PlanSchema = z.object({
  title: z.string().describe('研究/报告标题'),
  items: z
    .array(z.object({ direction: z.string().describe('该维度针对本项目的高层研究方向，一句话，叠加行业/公司特性，不要下钻到细节核验'), why: z.string().optional().describe('为何重要，一句话') }))
    .describe('与给定框架维度一一对应、顺序一致的研究方向'),
});

/**
 * 规划阶段：框架驱动。固定框架维度（锁定），只为每个维度生成本项目的「高层研究方向」，
 * 不下钻细节（细节留到执行阶段深挖）。保证报告骨架跨项目一致 + 本项目特化。
 */
export async function planResearch(
  model: LanguageModelV1,
  opts: { goal: ResearchGoal; contextDigest: string },
  onStep?: OnResearchStep,
): Promise<ResearchPlan> {
  const { goal, contextDigest } = opts;
  onStep?.({ kind: 'plan', text: '制定研究计划…' });
  const framework = goal.framework;
  const { object } = await withRetry(() =>
    generateObject({
      model,
      schema: PlanSchema,
      system: goal.system,
      prompt: `你要完成《${goal.title}》。
# 研究目标
${goal.objective}

# 固定分析框架（report 骨架，顺序固定、不可增删）
${framework.map((d, i) => `${i + 1}. ${d}`).join('\n')}

# 已知背景（项目上传材料 + 背景调查总览摘要）
${contextDigest || '（暂无背景，请基于专业经验规划）'}

请**为上面每一个框架维度，按顺序各给出一句本项目的研究方向**（items 数组，与框架维度一一对应、长度相同）。
要求：方向是**高层的、结合本行业/本公司特性的**研究切入点（例如"评估团队能否支撑X赛道全链路落地"），
**不要**一上来就陷进细节核验（如"某数字是否合理""某协议是否稳固"）——细节会在后续调研阶段自动展开。
【硬性约束】字符串内部不要使用英文双引号 "，需要引用时用中文「」或《》，否则会破坏 JSON。`,
      temperature: 0.3,
      maxTokens: 1400,
    }),
  );
  const steps = framework.map((dim, i) => ({
    id: i + 1,
    dimension: dim,
    question: object.items[i]?.direction?.trim() || `针对本项目评估「${dim}」`,
    why: object.items[i]?.why,
  }));
  // eslint-disable-next-line no-console
  console.log(`[research][${goal.agentId}] 📋 计划：${steps.length} 维度 — ${steps.map((s) => s.dimension).join(' / ')}`);
  onStep?.({ kind: 'plan', text: `计划就绪：${steps.length} 个研究维度` });
  return { title: object.title || goal.title, steps, sources: ['上传材料', '背景调查总览', 'web 搜索'] };
}

const WebQuerySchema = z.object({
  queries: z.array(z.string()).min(1).max(3).describe('1-3 条用于外部 web 搜索的查询词'),
  wechatKeyword: z
    .string()
    .optional()
    .describe('1 条用于微信公众号搜一搜的**短关键词**（品类/公司名/创始人/话题，如「具身智能 融资」），勿用长句；搜一搜是关键词匹配，与 web 查询词不同'),
});

/** 综合类角色需要读上游报告 */
const UPSTREAM_AGENTS = [
  'preliminary_screening', 'tech_savvy_master', 'business_analyst', 'market_researcher',
  'legal_expert', 'financial_analyst', 'investment_analyst', 'devils_advocate',
];

/**
 * 执行阶段（确定性流水线，复用背景调查的可靠模式）：
 *   开局读一次总览全部模块(缓存登记引用) + 综合角色读上游报告；
 *   每维度：取 BP 相关段 → 模型出 web 查询词 → 代码强制跑 web_search → 模型基于「总览+BP+web」写发现。
 * 不再让模型自由决定调不调工具 → web 一定发生、引用一定有、无重复读、预算可控。
 */
export async function executeResearch(
  model: LanguageModelV1,
  opts: { goal: ResearchGoal; plan: ResearchPlan; tools: ResearchTool[]; budget: ResearchBudget; refs?: RefCollector; onThinking?: (b: ResearchThinkingBlock) => void },
  onStep?: OnResearchStep,
): Promise<ResearchExecution> {
  const { goal, plan, tools, budget, refs, onThinking } = opts;
  const tag = `[${goal.agentId}]`;
  const overviewTool = tools.find((t) => t.name === 'read_overview_module');
  const sourcesTool = tools.find((t) => t.name === 'search_sources');
  const webTool = tools.find((t) => t.name === 'web_search');
  const wechatTool = tools.find((t) => t.name === 'wechat_search');
  const upstreamTool = tools.find((t) => t.name === 'read_upstream_report');
  const webPerDim = Math.min(3, Math.max(1, Math.ceil(budget.toolCallsPerStep / 4)));
  // 5+5 平行：总外部预算对半分给 博查 / 微信（无微信工具时博查独享全部）
  const webBudget = wechatTool ? Math.ceil(budget.maxToolCalls / 2) : budget.maxToolCalls;
  const wechatBudget = wechatTool ? Math.floor(budget.maxToolCalls / 2) : 0;

  // 开局：读一次总览全部模块（缓存，登记外部引用）
  let overviewDigest = '';
  if (overviewTool) {
    const parts: string[] = [];
    for (const k of MODULE_KEYS) {
      const t = await overviewTool.execute({ moduleKey: k }).catch(() => '');
      if (t && !t.includes('暂无数据')) parts.push(t);
    }
    overviewDigest = parts.join('\n\n');
    // eslint-disable-next-line no-console
    console.log(`[research]${tag} 📚 读总览 ${parts.length} 模块（缓存复用）`);
  }
  // 综合类角色：读一次上游报告
  let upstreamDigest = '';
  if (upstreamTool && goal.preferredTools.includes('read_upstream_report')) {
    const parts: string[] = [];
    for (const a of UPSTREAM_AGENTS) {
      if (a === goal.agentId) continue;
      const t = await upstreamTool.execute({ agentId: a }).catch(() => '');
      if (t && !t.includes('暂无') && t.length > 40) parts.push(t);
    }
    upstreamDigest = parts.join('\n\n');
    // eslint-disable-next-line no-console
    console.log(`[research]${tag} 📑 读上游报告 ${parts.length} 份`);
  }

  const findings: ResearchFinding[] = [];
  let webCalls = 0;
  let wechatCalls = 0;
  // eslint-disable-next-line no-console
  console.log(`[research]${tag} ▶ 确定性执行：${plan.steps.length} 维度，每维度 web ≤ ${webPerDim}${wechatTool ? `；博查预算 ${webBudget} + 微信预算 ${wechatBudget}` : ''}`);

  // 思考块①：确立研究框架（Gemini 式开场）
  onThinking?.({
    title: '确立研究框架',
    text: `为系统完成《${goal.title}》，我梳理出 ${plan.steps.length} 个研究维度：${plan.steps.map((s) => s.dimension ?? s.question).join('、')}。接下来将围绕这些维度，结合上传材料、背景调查与外部检索逐一深入。`,
    sources: [],
  });

  for (const step of plan.steps.slice(0, budget.maxSteps)) {
    const dim = step.dimension ?? step.question.slice(0, 20);
    const refsBefore = refs?.list().length ?? 0;
    // eslint-disable-next-line no-console
    console.log(`[research]${tag} ── 维度「${dim}」`);
    onStep?.({ kind: 'search', text: `调研：${dim}` });

    // BP 相关段
    const bpSec = sourcesTool ? await sourcesTool.execute({ query: `${dim} ${step.question}` }).catch(() => '') : '';

    // 模型出 web 查询词 + 微信短关键词（不调工具）
    let queries: string[] = [];
    let wechatKeyword = '';
    try {
      const { object } = await withRetry(() =>
        generateObject({
          model,
          schema: WebQuerySchema,
          system: goal.system,
          prompt: `# 标的背景（用于锚定搜索词，务必结合其所在行业/品类/赛道）
${(overviewDigest || bpSec).slice(0, 1000) || goal.title}

# 当前研究维度：${dim}
研究方向：${step.question}

请生成 1-${webPerDim} 条用于**外部 web 搜索**的查询词：
- 必须结合标的的真实行业/品类/赛道（不要凭空套用无关行业如 SaaS）；
- 优先搜行业规模/政策/竞品/可比公司/失败案例（传播度高、内容多），不要只搜这家小公司名本身。
${wechatTool ? '另外再给 1 条 **wechatKeyword**（微信公众号搜一搜用的短关键词，如「具身智能 融资」「XX机器人」）：搜一搜是关键词匹配，要短、要贴本维度最值得看自媒体/一级市场视角的点（融资/创始人/行业热点/政策/舆情），不要写成长句。\n' : ''}【硬性约束】字符串内不要用英文双引号 "。`,
          temperature: 0.3,
          maxTokens: 300,
        }),
      );
      queries = object.queries.slice(0, webPerDim);
      wechatKeyword = (object.wechatKeyword ?? '').trim();
    } catch {
      queries = [];
    }

    // 代码强制跑 web 搜索（博查，预算 webBudget）
    const webOuts: string[] = [];
    if (webTool) {
      for (const q of queries) {
        if (webCalls >= webBudget) break;
        webCalls++;
        const out = await webTool.execute({ query: q }).catch(() => '');
        if (out && !out.includes('无搜索结果')) webOuts.push(out);
      }
    }
    // 平行跑微信搜一搜（每维度 1 次短关键词，预算 wechatBudget）；无关键词则退回用维度名
    if (wechatTool && wechatCalls < wechatBudget) {
      const kw = wechatKeyword || dim;
      wechatCalls++;
      const out = await wechatTool.execute({ keyword: kw }).catch(() => '');
      if (out && !out.includes('无微信结果')) webOuts.push(out);
    }
    // eslint-disable-next-line no-console
    console.log(`[research]${tag}    web ${queries.length} 查询 + 微信 ${wechatTool ? 1 : 0} → ${webOuts.length} 有效结果`);

    // 综合写发现（无工具）
    try {
      const { text } = await generateText({
        model,
        system: goal.system,
        prompt: `# 研究维度：${dim}
研究方向：${step.question}

# 内部·背景调查总览（[n] 为外部来源编号）
${overviewDigest.slice(0, 4500) || '（无）'}
${upstreamDigest ? `\n# 内部·上游专家报告（节选）\n${upstreamDigest.slice(0, 4000)}\n` : ''}
# 内部·上传材料相关段（每段前的〔文件名 p.N〕即该内容的来源标签）
${bpSec || '（无）'}

# 外部检索结果（web 搜索 + 微信公众号，[n] 为来源编号）
${webOuts.join('\n') || '（本维度无有效外部结果）'}

# 任务
基于以上证据，用 3-6 句话写出本维度「${dim}」的关键发现（含具体数据/事实/疑点）。
- 外部数据/事实 → 用**半角方括号** [n]（如 [1] [2]，编号即上方来源），**不要用全角〔〕**；
- 上传材料内容 → **原样照抄该段前的〔文件名 p.N〕标签**（如〔Genesis Financial Model p.3〕〔红杉访谈〕），不要一律写成 BP；没有证据支撑处 → 写〔推断〕；绝不编造来源编号或数据。`,

        temperature: 0.4,
        maxTokens: 1200,
      });
      const finding = text.trim();
      // eslint-disable-next-line no-console
      console.log(`[research]${tag}    发现 ${finding.length} 字`);
      if (finding) {
        findings.push({ step: step.id, text: finding });
        onStep?.({ kind: 'synth', text: finding.length > 60 ? finding.slice(0, 60) + '…' : finding });
        // 思考块②…：本维度的叙事 + 查阅的来源（Gemini 式）
        const dimSources = (refs?.list() ?? []).slice(refsBefore).map((r) => ({ title: r.title, url: r.url, site: r.site }));
        onThinking?.({ title: dim, text: stripMarks(finding), sources: dimSources });
      }
    } catch (err) {
      // eslint-disable-next-line no-console
      console.log(`[research]${tag}    维度失败：${String(err).slice(0, 100)}`);
      onStep?.({ kind: 'error', text: `研究步骤失败：${String(err).slice(0, 80)}` });
    }
  }

  // eslint-disable-next-line no-console
  console.log(`[research]${tag} ◀ 执行结束：${findings.length} 条发现 / 博查 ${webCalls} 次 + 微信 ${wechatCalls} 次`);
  onStep?.({ kind: 'info', text: `调研完成：${findings.length} 条发现 / ${webCalls + wechatCalls} 次外部搜索（博查 ${webCalls} + 微信 ${wechatCalls}）` });
  return { findings, toolCalls: webCalls + wechatCalls };
}

export interface WriteResult {
  markdown: string;
  scores?: Report['scores'];
  radar?: RadarPoint[];
  totalScore?: number;
  conclusion?: string;
}

const ScoreSchema = z.object({
  scores: z
    .array(z.object({ dimension: z.string().describe('评估维度名'), score: z.number().describe('0-100 整数') }))
    .min(3)
    .max(10)
    .describe('与本报告相关的评估维度评分'),
  totalScore: z.number().describe('综合分 0-100'),
  conclusion: z.string().describe('一句话核心结论'),
});

const norm100 = (n: number) => Math.min(100, Math.max(0, Math.round(n)));

/** 结构化评分（generateObject + 重试，替代易碎的 [SCORES] 文本解析）。失败返回 undefined（报告仍出） */
async function scoreReport(
  model: LanguageModelV1,
  goal: ResearchGoal,
  body: string,
): Promise<{ scores: Report['scores']; radar: RadarPoint[]; totalScore: number; conclusion: string } | undefined> {
  try {
    const { object } = await withRetry(() =>
      generateObject({
        model,
        schema: ScoreSchema,
        system: goal.system,
        prompt: `以下是你刚完成的《${goal.title}》正文。请据此给出结构化评分。
${body.slice(0, 7000)}

要求：给出 5-7 个与本报告相关的评估维度，每个 0-100 分；totalScore 为综合分（0-100）；conclusion 为一句话核心结论。
【硬性约束】字符串内不要使用英文双引号 "，用中文「」或《》。`,
        temperature: 0.2,
        maxTokens: 800,
      }),
    );
    const scores = object.scores.map((s) => ({ dimension: s.dimension, score: norm100(s.score) }));
    return {
      scores,
      radar: scores.map((s) => ({ subject: s.dimension, score: s.score, fullMark: 100 })),
      totalScore: norm100(object.totalScore),
      conclusion: object.conclusion,
    };
  } catch {
    return undefined;
  }
}

/** 写作阶段：① generateText 写正文（带 [n] 引用）② generateObject 结构化评分。 */
export async function writeReport(
  model: LanguageModelV1,
  opts: {
    goal: ResearchGoal;
    plan: ResearchPlan;
    findings: ResearchFinding[];
    references: { n: number; title: string; url: string; site?: string }[];
    budget: ResearchBudget;
    /** BP 及上传资料（摘要+关键段），写作期直接注入以保证 grounding */
    sourcesText?: string;
  },
  onStep?: OnResearchStep,
): Promise<WriteResult> {
  const { goal, plan, findings, references, budget, sourcesText } = opts;
  onStep?.({ kind: 'synth', text: '撰写报告…' });
  const evidence = findings.length
    ? findings.map((f) => `【${plan.steps.find((s) => s.id === f.step)?.dimension ?? '步骤' + f.step}】${f.text}`).join('\n\n')
    : '（本次调研未取得有效外部证据，请基于项目资料与专业判断撰写，并标注假设）';
  const refList = references.length
    ? references.map((r) => `[${r.n}] ${r.title} — ${r.url}`).join('\n')
    : '（无外部来源）';
  const bpBlock = sourcesText?.trim()
    ? `\n# 项目上传材料（第一手材料；每份资料头标有「引用标签〔…〕」，PDF 含「第 N 页」页码）\n${sourcesText.trim()}\n`
    : '';

  const { text } = await generateText({
    model,
    system: goal.system,
    prompt: `${goal.writeInstruction}

# 报告框架（按此骨架成文，逐节展开）
${goal.framework.map((d, i) => `${i + 1}. ${d}`).join('\n')}
${bpBlock}
# 调研发现（你的证据，按框架维度归类）
${evidence}

# 可引用外部来源
${refList}

# 写作要求
- 以上传材料为第一手依据，结合调研发现写作；判断要有出处、可追溯。
- **引用规范（两种记号严格区分，不可混用）**：
  · 外部来源 → 必须用**半角方括号** [n]（如 [1] [2]，n 为上面来源表编号），**不要用全角〔〕**——渲染时会变成可跳转链接；
  · 上传材料 → 用全角〔文件名 p.N〕，**文件名取资料头/检索结果里的「引用标签」**（如〔Genesis Financial Model p.3〕〔红杉访谈〕〔Investor Memo p.5〕；无页码则省略 p.N）；**不要一律写 BP，也不要自己编"〔BP股权结构〕"这类标签**；
  · 没有出处的判断写〔推断〕，不要编造来源编号或页码。
- **充分引用**：上面「调研发现」里已带了大量来源编号 [n]，写作时**务必保留并尽可能多地引用**这些来源——凡是引用自外部的数据/事实/竞品/政策，都要带上对应 [n]，不要在压缩时把来源丢掉。一篇扎实的报告通常会引用 8 条以上外部来源。
- 结构清晰、洞察优先、避免堆砌。直接输出 Markdown 正文，不要输出评分或 JSON。`,
    temperature: 0.5,
    maxTokens: budget.maxTokens,
  });
  const markdown = text.trim();

  onStep?.({ kind: 'synth', text: '结构化评分…' });
  const scoring = await scoreReport(model, goal, markdown);
  onStep?.({ kind: 'done', text: '报告完成' });
  return { markdown, ...(scoring ?? {}) };
}
