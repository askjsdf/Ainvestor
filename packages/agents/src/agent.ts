import { generateText, tool, type LanguageModelV1 } from 'ai';
import { z } from 'zod';
import { AGENTS, type AgentId, type AgentEvent, type Report, type RadarPoint, type DeckContent } from '@ainvestor/shared';
import { PROMPTS } from './prompts';
import { REPORT_TITLES } from './schema';
import { NEXT_ACTION_MEMO_INSTRUCTION } from './research/roles';

export interface AgentChatCtx {
  agentId: AgentId;
  projectId: string;
  project: { name: string; industry: string; financingRound: string; description: string };
  sourcesText: string;
  userMessage: string;
  /** 对话历史文本（团队群聊=共享上下文；私聊=本会话历史）。可选 */
  history?: string;
  /** 额外上下文（如：该专家自己的报告结论 / 团队已有结论摘要）。可选 */
  extraContext?: string;
  /** 历史/上下文来源标签，用于提示词措辞，如「团队群聊」「与你的私聊」 */
  contextLabel?: string;
}

const now = () => new Date().toISOString();
const uid = () => (globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2)).replace(/-/g, '').slice(0, 16);

export interface AgentReportCtx {
  agentId: AgentId;
  projectId: string;
  runId: string;
  project: { name: string; industry: string; financingRound: string; description: string };
  sourcesText: string;
  upstream: { nickname: string; title: string; conclusion: string; markdown?: string }[];
  /** 项目档案卡（常驻关键事实） */
  factCard?: string;
  /** 总监动态编排时的"本次侧重点" */
  focus?: string;
  /** 自定义报告标题（不传则用该角色默认标题）——能力工具化：可写任意主题报告 */
  title?: string;
  /** 显式版本归属：标记本次为某文档的新版本（AI 判定 supersedes） */
  lineageId?: string;
  emit: (e: AgentEvent) => void | Promise<void>;
}

export const SCORES_JSON_INSTRUCTION = `
【重要】请在报告最上方（在所有正文内容之前）先显示一个可视化雷达图，使用以下格式：
\`\`\`json
{
  "type": "chart",
  "chartType": "radar",
  "title": "项目多维度评分雷达图",
  "labels": ["维度名1", "维度名2", "维度名3", ...],
  "datasets": [
    {
      "label": "评分",
      "data": [分数1, 分数2, 分数3, ...],
      "backgroundColor": "rgba(54, 162, 235, 0.2)",
      "borderColor": "rgba(54, 162, 235, 1)",
      "borderWidth": 2
    }
  ]
}
\`\`\`
【重要】雷达图的维度数量必须与该角色的评分维度数量完全一致（有的角色可能是5个维度，有的可能是12个维度）。

完成报告正文后，在最后另起一行，输出以下格式的结构化评分（必须输出，不可省略，必须包含 radar 字段）：
[SCORES]{"scores":[{"dimension":"维度名","score":整数},{"dimension":"维度名","score":整数},...],"radar":[{"subject":"维度名","score":整数},{"subject":"维度名","score":整数},...],"totalScore":整数,"conclusion":"一句话核心结论"}[/SCORES]
【重要】radar 必须包含所有评分维度（至少 5 个），格式必须是 [{"subject": "维度名", "score": 整数}]；所有 score 和 totalScore 必须是 0-100 之间的整数；雷达图维度、scores 维度、radar 维度三者必须完全一致。`;

function buildUserPrompt(ctx: AgentReportCtx, title: string): string {
  const src = ctx.sourcesText.trim() || '（暂无已解析资料，请基于项目简介与你的专业经验合理推断，并标注假设）';
  const upstream = ctx.upstream.length
    ? `\n# 上游专家报告（完整，供交叉印证）\n${ctx.upstream
        .map((u) => `## ${u.nickname}《${u.title}》\n结论：${u.conclusion}\n${u.markdown ?? ''}`)
        .join('\n\n')}\n`
    : '';
  const card = ctx.factCard?.trim() ? `\n# 项目档案卡（关键事实）\n${ctx.factCard.trim()}\n` : '';
  const focus = ctx.focus?.trim()
    ? `\n# 本次分析侧重（投资总监指派，请重点回应）\n${ctx.focus.trim()}\n`
    : '';
  return `# 标的项目
- 名称：${ctx.project.name}
- 赛道：${ctx.project.industry} · ${ctx.project.financingRound}
- 简介：${ctx.project.description}
${card}
# 项目资料（完整）
${src}
${upstream}${focus}

# 输出要求
请按你的角色职责，输出一份**精炼、有洞察力**的《${title}》。报告内容应包含：
1. 核心分析框架（简要说明方法论）
2. 关键发现和数据支撑（选最重要的 3-5 个点）
3. 风险评估和应对建议
4. 清晰结论和行动建议

报告应**简洁有力**，控制在 1000-1500 字左右，避免冗长铺垫，直击要点。请使用严格的 Markdown 格式，包含必要的小标题、列表和关键数据。
${SCORES_JSON_INSTRUCTION}`;
}

/** 从模型输出中提取 [SCORES]...[/SCORES] 结构化评分，返回清洁 markdown 和评分数据 */
export function extractScores(fullText: string): {
  markdown: string;
  scores?: Report['scores'];
  radar?: RadarPoint[];
  totalScore?: number;
  conclusion?: string;
} {
  const match = fullText.match(/\[SCORES\]([\s\S]*?)\[\/SCORES\]/);
  if (!match) return { markdown: fullText };

  const markdown = fullText.replace(/\[SCORES\][\s\S]*?\[\/SCORES\]/, '').trimEnd();
  try {
    const obj = JSON.parse(match[1].trim());
    return {
      markdown,
      scores: Array.isArray(obj.scores) ? obj.scores : undefined,
      radar: Array.isArray(obj.radar)
        ? obj.radar.map((r: { subject: string; score: number }) => ({ subject: r.subject, score: r.score, fullMark: 100 }))
        : undefined,
      totalScore: typeof obj.totalScore === 'number'
        ? Math.min(100, Math.max(0, Math.round(obj.totalScore)))
        : undefined,
      conclusion: typeof obj.conclusion === 'string' ? obj.conclusion : undefined,
    };
  } catch (e) {
    console.error('[agent] SCORES JSON parse error:', e, '\nRaw:', match[1]);
    return { markdown };
  }
}

/** 执行一个 Agent：单次调用生成报告正文 + 内嵌结构化评分，全程发事件，返回定稿报告 */
export async function runAgentReport(
  ctx: AgentReportCtx,
  model: LanguageModelV1,
  maxTokens = 32000,
): Promise<Report> {
  const { agentId, projectId, runId, emit } = ctx;
  const title = ctx.title?.trim() || REPORT_TITLES[agentId] || '分析报告';
  const system = PROMPTS[agentId];
  const userPrompt = buildUserPrompt(ctx, title);
  const reportId = uid();

  await emit({ type: 'agent.status', projectId, agentId, status: 'analyzing', latestOutput: '分析资料中…', progress: 30, at: now() });

  const skeleton: Report = {
    id: reportId, projectId, runId, agentId, kind: 'report', title, markdown: '',
    lineageId: ctx.lineageId, status: 'streaming', createdAt: now(), updatedAt: now(),
  };
  await emit({ type: 'agent.output', projectId, agentId, report: skeleton, at: now() });
  await emit({ type: 'agent.status', projectId, agentId, status: 'writing', latestOutput: '撰写报告中…', progress: 60, at: now() });

  try {
    // 单次调用：报告正文 + 末尾 [SCORES]...[/SCORES] 评分 JSON
    const { text: fullText } = await generateText({
      model, system, prompt: userPrompt, maxTokens, temperature: 0.6,
    });

    // 提取评分，清除 [SCORES] 标记后的 markdown 才发给前端
    const { markdown, scores, radar, totalScore, conclusion } = extractScores(fullText);

    // eslint-disable-next-line no-console
    console.log(`[agent] ${agentId} done: markdownLen=${markdown.length} totalScore=${totalScore} radar=${radar?.length}`);

    // 分块发送 markdown（模拟流式效果）
    const CHUNK = 16;
    for (let i = 0; i < markdown.length; i += CHUNK) {
      await emit({ type: 'agent.token', projectId, agentId, targetId: reportId, target: 'report', delta: markdown.slice(i, i + CHUNK), at: now() });
    }

    const final: Report = {
      ...skeleton, markdown, scores, radar, totalScore, conclusion, status: 'ready', updatedAt: now(),
    };
    await emit({ type: 'agent.output', projectId, agentId, report: final, at: now() });
    await emit({
      type: 'agent.status', projectId, agentId, status: 'done',
      latestOutput: conclusion ?? `${AGENTS[agentId].roleCh}完成`, progress: 100, at: now(),
    });
    return final;
  } catch (err) {
    const errReport: Report = {
      ...skeleton,
      markdown: `> ⚠️ 分析过程中发生错误，请重试该工作流。\n\n\`\`\`\n${String(err).slice(0, 200)}\n\`\`\``,
      status: 'error', updatedAt: now(),
    };
    await emit({ type: 'agent.output', projectId, agentId, report: errReport, at: now() });
    await emit({ type: 'agent.status', projectId, agentId, status: 'error', latestOutput: '分析失败，请重试', progress: 0, at: now() });
    throw err;
  }
}

/**
 * 执行一个 Agent 对话：快速回答，不生成完整报告。
 * 纯计算，不发任何事件（状态/流式由 orchestrator 统一管理）。
 * 支持注入对话历史（多轮记忆 / 团队共享上下文）与额外上下文（自己的报告等）。
 */
export async function runAgentChat(
  ctx: AgentChatCtx,
  model: LanguageModelV1,
  maxTokens = 2000,
): Promise<string> {
  const { agentId, project, sourcesText, userMessage, history, extraContext, contextLabel } = ctx;
  const system = PROMPTS[agentId];

  // sourcesText 已由上游 loadSourcesText 按 token 预算 + 逐文件公平配额裁好，直接整体注入
  // （不再硬砍 3000 字符——否则财务模型等靠后大文件看不到，无法回答"分析财务"这类问题）。
  const src = sourcesText.trim() || '（暂无已解析资料）';
  const historyBlock = history?.trim()
    ? `\n# ${contextLabel ?? '对话历史'}（供你理解上下文，越靠后越新）\n${history.trim().slice(-4000)}\n`
    : '';
  const extraBlock = extraContext?.trim()
    ? `\n# 参考资料（你已有的结论 / 团队上下文）\n${extraContext.trim().slice(0, 3000)}\n`
    : '';

  const userPrompt = `# 标的项目
- 名称：${project.name}
- 赛道：${project.industry} · ${project.financingRound}
- 简介：${project.description}

# 项目资料摘要
${src}
${extraBlock}${historyBlock}
# 用户最新问题
${userMessage}

请以你的专业身份，结合上述上下文，用简洁、专业的语言回答用户。可承接上文、可追问澄清。不需要生成完整报告，不需要输出雷达图或评分。`;

  const { text } = await generateText({
    model, system, prompt: userPrompt, maxTokens, temperature: 0.7,
  });
  return text;
}

export interface AgentMeetingCtx {
  agentId: AgentId;
  project: { name: string; industry: string; financingRound: string; description: string };
  sourcesText: string;
  topic: string;
  /** 本场会议此前发言（按顺序），后发言者可见并可回应/反驳 */
  prior: { nickname: string; content: string }[];
  /** 上游专家报告结论（会议背景） */
  upstream?: { nickname: string; conclusion: string }[];
}

/**
 * 一次会议发言：简短、有立场、可回应前面发言者。纯计算不发事件。
 */
export async function runAgentMeetingTurn(
  ctx: AgentMeetingCtx,
  model: LanguageModelV1,
  maxTokens = 700,
): Promise<string> {
  const { agentId, project, sourcesText, topic, prior, upstream } = ctx;
  const system = PROMPTS[agentId];
  const src = sourcesText.trim() || '（暂无已解析资料）';
  const upstreamBlock = upstream?.length
    ? `\n# 尽调结论（背景）\n${upstream.map((u) => `- ${u.nickname}：${u.conclusion}`).join('\n')}\n`
    : '';
  const priorBlock = prior.length
    ? `\n# 会议室此前发言（请回应/补充/反驳，不要重复）\n${prior.map((p) => `【${p.nickname}】${p.content}`).join('\n\n')}\n`
    : '\n（你是第一个发言的人，请先亮明立场）\n';

  const userPrompt = `# 投委会会议
- 标的：${project.name}（${project.industry} · ${project.financingRound}）
- 议题：${topic}

# 项目资料摘要
${src}
${upstreamBlock}${priorBlock}
请以你的专业身份做一次**简短有力**的会议发言（150-250字）：表达你的**倾向、最关键的顾虑或前提条件**（可以是"倾向积极/中性/审慎"，但这是分析立场而非替投资人裁决投/不投），给出 1-2 个最关键理由，并对前面发言中你不认同的观点直接交锋。口语化、像真在开会，不要写报告格式、不要评分。`;

  const { text } = await generateText({
    model, system, prompt: userPrompt, maxTokens, temperature: 0.8,
  });
  return text;
}

// ─── 项目档案卡：从全量资料提炼常驻事实卡 ────────────────────────────────────

/**
 * 基于全量资料生成"项目事实卡"（结构化关键事实），常驻注入各 agent。
 * 第一行为「一句话定位：…」，便于回填 project.description。
 */
export async function generateFactCard(
  model: LanguageModelV1,
  input: { projectName: string; sourcesText: string },
  maxTokens = 900,
): Promise<string> {
  const src = input.sourcesText.trim();
  if (!src) return '';
  const { text } = await generateText({
    model,
    system:
      '你是投资分析助理。请从用户提供的项目资料中提炼一张精炼、客观的"项目事实卡"，供团队各专家随时参考。只输出事实，不做评价。',
    prompt: `项目名：${input.projectName}

资料：
${src}

请输出"项目事实卡"（Markdown，250-450字），严格按以下结构，缺失项写"未披露"：
一句话定位：（第一行，一句话说清是做什么的）
- 赛道 / 阶段：
- 团队：（创始人背景、规模）
- 产品 / 技术：
- 商业模式：
- 关键数字：（营收/增长/客户数/客单价/估值/融资额等，能找到都列）
- 本轮融资：
- 核心风险：`,
    maxTokens,
    temperature: 0.2,
  });
  return text.trim();
}

// ─── Agentic：agent 自主决定 回话 / 产出报告（含 AI 判断版本） ────────────────────

export type AgentAction =
  | { kind: 'reply'; text?: string } // text 可选：路由到「回话」后，完整答案由 runAgentChat 单独生成（纯文本，不受工具参数长度限制）
  | { kind: 'write_report'; title: string; focus?: string; supersedesId?: string };

export interface DecideCtx {
  agentId: AgentId;
  project: { name: string; industry: string; financingRound: string; description: string };
  sourcesText: string;
  /** 团队已有报告（完整，供专家参考其他人结论） */
  reportsText?: string;
  /** 项目档案卡（常驻） */
  factCard?: string;
  userMessage: string;
  history?: string;
  /** 该专家已有的文档（供 AI 判断"优化/新版本"时填 supersedesId） */
  existingDocs: { id: string; title: string; version: number }[];
}

/**
 * agent 读用户消息，自主决定：直接回话(reply) 还是 产出/优化一份报告(write_report)。
 * write_report 时由 AI 判断是否为某已有文档的新版本（supersedesId）。
 */
export async function decideAgentAction(ctx: DecideCtx, model: LanguageModelV1): Promise<AgentAction> {
  const { agentId, project, sourcesText, reportsText, factCard, userMessage, history, existingDocs } = ctx;
  const docList = existingDocs.length
    ? existingDocs.map((d) => `  - id=${d.id} 《${d.title}》(当前v${d.version})`).join('\n')
    : '  （你还没有产出过文档）';
  const src = sourcesText.trim() || '（暂无资料）';

  try {
    const result = await generateText({
      model,
      toolChoice: 'required',
      tools: {
        reply: tool({
          description:
            '【默认】口头回答用户的提问/咨询/观点征询（不产出可保存文档）。你**只需选择此工具表示「将口头回答」，不要在参数里写出完整答案**（完整回答会另行生成，避免长文撑爆工具参数）。拿不准用哪个工具时，一律用 reply。',
          parameters: z.object({}),
        }),
        write_report: tool({
          description:
            '仅当用户明确索要一份"可保存的书面产出"时调用（必须同时出现 产出动词[写/生成/出/做/整理/输出/形成/起草] + 产出物名词[一份/报告/文档/分析报告/专题/评估/备忘录/方案]）。supersedesId 默认留空；仅当用户要求"优化/修订/更新/重写 你已有的某份报告"时，才填该报告 id。',
          parameters: z.object({
            title: z.string().describe('报告标题，贴合用户需求'),
            focus: z.string().optional().describe('本次撰写的侧重点/具体要求'),
            supersedesId: z.string().optional().describe('仅“优化某份已有报告”时填该报告 id；新报告必须留空'),
          }),
        }),
      },
      system: `${PROMPTS[agentId]}

# 如何选择工具（重要，严格遵守）
默认用 reply 口头回答。**只有当用户明确索要"一份可保存的书面产出"时才用 write_report。拿不准 → reply。**

判定标准：
- write_report：用户的话里**同时**有「产出动词(写/生成/出/做/整理/输出/形成/起草)」+「产出物名词(一份/报告/文档/分析报告/专题/评估/备忘录/方案)」。
  · 优化已有报告（"把那份《X》优化/修订/重写一下"）→ write_report 且 supersedesId 填《X》的 id。
- reply：其余一切——疑问句(…多少/怎么看/如何/为什么/有哪些/能否/值不值/…吗)、征求观点、口头评价、快速判断、追问、解释概念、闲聊。

示例：
- "TAM多大？" / "你怎么看团队？" / "现金流够撑多久？" / "简单说说值不值得投" / "分析一下市场" / "深入讲讲技术壁垒" → **reply**
- "写一份初筛报告" / "出一份市场分析报告" / "生成技术尽调文档" / "再写个更充分的版本" / "把刚才那份报告优化一下" → **write_report**

# 你已有的文档（仅"优化已有"时才用其 id 作 supersedesId）：
${docList}

# 标的：${project.name}（${project.industry}·${project.financingRound}）
${factCard ? `# 项目档案卡（关键事实）\n${factCard}\n` : ''}# 已上传资料（完整）
${src}
${reportsText ? `\n# 团队已有报告（完整）\n${reportsText}\n` : ''}${history ? `\n# 对话历史\n${history}` : ''}`,
      prompt: `用户说：「${userMessage}」`,
      maxTokens: 1500,
      temperature: 0.2,
    });
    const call = result.toolCalls[0];
    if (call?.toolName === 'write_report') {
      return { kind: 'write_report', title: call.args.title, focus: call.args.focus, supersedesId: call.args.supersedesId };
    }
    // reply（或未识别）→ 只返回路由决定，完整答案交给 runAgentChat 生成
    return { kind: 'reply' };
  } catch (err) {
    console.error('[agent] decideAgentAction failed:', err);
  }
  // 失败也回退到「回话」路由（答案仍由 runAgentChat 生成，不再是套话兜底）
  return { kind: 'reply' };
}

// ─── 二次综合产出：投资备忘录(memo) / 演示文稿(deck) ───────────────────────────

export interface ProduceCtx {
  agentId: AgentId;
  projectId: string;
  runId: string;
  project: { name: string; industry: string; financingRound: string; description: string };
  /** 全部上游报告（供二次综合，不是简单拼接） */
  reports: { nickname: string; title: string; conclusion: string; markdown: string }[];
  /** 完整已上传资料 */
  sourcesText?: string;
  /** 项目档案卡 */
  factCard?: string;
  focus?: string;
  title?: string;
  lineageId?: string;
  emit: (e: AgentEvent) => void | Promise<void>;
}

function reportsDigest(reports: ProduceCtx['reports'], perLen = 1200): string {
  if (!reports.length) return '（暂无专家报告，请基于项目信息合理综合并标注假设）';
  return reports
    .map((r) => `## ${r.nickname}《${r.title}》\n结论：${r.conclusion}\n${(r.markdown || '').slice(0, perLen)}`)
    .join('\n\n');
}

/** AI 二次综合所有报告 → 一份《投资待办事项 · Next Action Memo》（memo 文档） */
export async function synthesizeMemo(ctx: ProduceCtx, model: LanguageModelV1, maxTokens = 8000): Promise<Report> {
  const { agentId, projectId, runId, project, emit } = ctx;
  const title = ctx.title?.trim() || '投资待办事项';
  const reportId = uid();
  const skeleton: Report = { id: reportId, projectId, runId, agentId, kind: 'memo', title, markdown: '', lineageId: ctx.lineageId, status: 'streaming', createdAt: now(), updatedAt: now() };
  await emit({ type: 'agent.status', projectId, agentId, status: 'writing', latestOutput: '整理投资待办事项…', progress: 40, at: now() });
  await emit({ type: 'agent.output', projectId, agentId, report: skeleton, at: now() });

  const prompt = `# 标的项目
- ${project.name}（${project.industry} · ${project.financingRound}）
- ${project.description}
${ctx.factCard ? `\n# 项目档案卡（关键事实）\n${ctx.factCard}\n` : ''}${ctx.sourcesText ? `\n# 已上传资料（完整）\n${ctx.sourcesText}\n` : ''}
# 团队各专家报告（请综合提炼，转成可执行待办，不要照抄堆砌）
${reportsDigest(ctx.reports)}

# 任务
${NEXT_ACTION_MEMO_INSTRUCTION}${ctx.focus ? `\n\n本次侧重：${ctx.focus}` : ''}`;

  try {
    const { text } = await generateText({ model, system: PROMPTS[agentId], prompt, maxTokens, temperature: 0.5 });
    const conclusion = text.split('\n').filter((l) => l.trim()).slice(-1)[0]?.replace(/[#*>-]/g, '').slice(0, 80);
    const final: Report = { ...skeleton, markdown: text.trim(), conclusion, status: 'ready', updatedAt: now() };
    await emit({ type: 'agent.output', projectId, agentId, report: final, at: now() });
    await emit({ type: 'agent.status', projectId, agentId, status: 'done', latestOutput: '投资待办事项已生成', progress: 100, at: now() });
    return final;
  } catch (err) {
    const errReport: Report = { ...skeleton, markdown: `> ⚠️ 投资待办事项生成失败：${String(err).slice(0, 200)}`, status: 'error', updatedAt: now() };
    await emit({ type: 'agent.output', projectId, agentId, report: errReport, at: now() });
    await emit({ type: 'agent.status', projectId, agentId, status: 'error', latestOutput: '生成失败', progress: 0, at: now() });
    throw err;
  }
}

function deckToMarkdown(deck: DeckContent): string {
  return deck.slides
    .map((s, i) => `## ${i + 1}. ${s.title}\n${s.bullets.map((b) => `- ${b}`).join('\n')}${s.note ? `\n\n> 备注：${s.note}` : ''}`)
    .join('\n\n');
}

/** AI 二次加工所有信息 → 结构化演示文稿内容（deck 文档；content 存幻灯片，markdown 存可读大纲） */
export async function buildDeck(ctx: ProduceCtx, model: LanguageModelV1, maxTokens = 6000): Promise<Report> {
  const { agentId, projectId, runId, project, emit } = ctx;
  const title = ctx.title?.trim() || 'IC 路演 PPT';
  const reportId = uid();
  const skeleton: Report = { id: reportId, projectId, runId, agentId, kind: 'deck', title, markdown: '', lineageId: ctx.lineageId, status: 'streaming', createdAt: now(), updatedAt: now() };
  await emit({ type: 'agent.status', projectId, agentId, status: 'writing', latestOutput: '设计演示文稿…', progress: 40, at: now() });
  await emit({ type: 'agent.output', projectId, agentId, report: skeleton, at: now() });

  const prompt = `# 标的项目
- ${project.name}（${project.industry} · ${project.financingRound}）
- ${project.description}
${ctx.factCard ? `\n# 项目档案卡（关键事实）\n${ctx.factCard}\n` : ''}${ctx.sourcesText ? `\n# 已上传资料（完整）\n${ctx.sourcesText}\n` : ''}
# 团队各专家报告（请提炼成路演要点，不要堆砌）
${reportsDigest(ctx.reports, 800)}

# 任务
基于以上信息，生成一套投委会路演幻灯片。**只输出 JSON**，格式：
{"slides":[{"title":"页标题","bullets":["要点1","要点2"],"note":"演讲备注(可选)"}]}
要求：8-12 页，逻辑为 封面/项目概述/团队/市场/产品技术/商业模式/财务/风险/投资分析与建议/下一步计划。投资分析与建议页可含倾向性参考但注明仅供参考、不替投资人裁决投/不投。每页 3-5 个精炼要点。${ctx.focus ? `本次侧重：${ctx.focus}` : ''}`;

  try {
    const { text } = await generateText({ model, system: PROMPTS[agentId], prompt, maxTokens, temperature: 0.5 });
    const m = text.match(/\{[\s\S]*\}/);
    let deck: DeckContent = { slides: [] };
    if (m) {
      try {
        const parsed = JSON.parse(m[0]);
        if (Array.isArray(parsed?.slides)) {
          deck = {
            slides: parsed.slides
              .filter((s: unknown) => s && typeof s === 'object')
              .map((s: { title?: unknown; bullets?: unknown; note?: unknown }) => ({
                title: String(s.title ?? '').slice(0, 120),
                bullets: Array.isArray(s.bullets) ? s.bullets.map((b: unknown) => String(b)).slice(0, 8) : [],
                note: s.note ? String(s.note).slice(0, 300) : undefined,
              })),
          };
        }
      } catch {
        /* fall through to empty deck */
      }
    }
    if (!deck.slides.length) deck.slides = [{ title: project.name, bullets: ['（演示文稿生成失败，请重试）'] }];
    const final: Report = { ...skeleton, content: deck, markdown: deckToMarkdown(deck), conclusion: `${deck.slides.length} 页路演`, status: 'ready', updatedAt: now() };
    await emit({ type: 'agent.output', projectId, agentId, report: final, at: now() });
    await emit({ type: 'agent.status', projectId, agentId, status: 'done', latestOutput: '演示文稿已生成', progress: 100, at: now() });
    return final;
  } catch (err) {
    const errReport: Report = { ...skeleton, markdown: `> ⚠️ 演示文稿生成失败：${String(err).slice(0, 200)}`, status: 'error', updatedAt: now() };
    await emit({ type: 'agent.output', projectId, agentId, report: errReport, at: now() });
    await emit({ type: 'agent.status', projectId, agentId, status: 'error', latestOutput: '生成失败', progress: 0, at: now() });
    throw err;
  }
}
