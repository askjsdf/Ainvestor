/**
 * Director（投资总监）—— 带工具的真 Agent。
 * 工具1: run_workflow      → 触发现成工作流之一
 * 工具2: compose_and_run   → 自定义编排专家序列（全自由动态编排）
 * 工具3: just_reply        → 纯聊天回复
 *
 * 小模型友好：toolChoice:'required' 强制工具调用。旁白由工具参数 narration 承载，
 * 保证先输出旁白再触发执行。
 */
import { generateText, tool } from 'ai';
import { z } from 'zod';
import type { LanguageModelV1 } from 'ai';
import { WORKFLOW_DEFS, AGENT_LIST, stageTitle, type AgentId, type OverviewModuleKey } from '@ainvestor/shared';
import { PROMPTS } from './prompts';

const OVERVIEW_MODULE_KEYS = [
  'positioning', 'team', 'product', 'market', 'competition',
  'businessModel', 'traction', 'financials', 'funding', 'risk',
] as const;

const WORKFLOW_IDS = WORKFLOW_DEFS.map((w) => w.id) as [string, ...string[]];
const WORKFLOW_LIST = WORKFLOW_DEFS.map((w) => `  • ${w.id}：${w.title} — ${w.desc}`).join('\n');
const AGENT_ENUM = AGENT_LIST.map((a) => a.id) as [AgentId, ...AgentId[]];
const AGENT_LIST_TEXT = AGENT_LIST.filter((a) => a.id !== 'meeting_manager')
  .map((a) => `  • ${a.id}：${a.nickname} — ${a.duty}`)
  .join('\n');

/** 总监动态编排的一步：若干专家（可并行）+ 本步侧重；mode 决定是各写报告还是开会讨论 */
export interface ComposedStep {
  agents: AgentId[];
  parallel?: boolean;
  focus?: string;
  mode?: 'report' | 'meeting';
}

export interface DirectorPlan {
  /** 触发哪个现成工作流（null = 纯聊天回复 或 走 compose） */
  workflowId: string | null;
  /** 老张的旁白（先展示给用户） */
  narration: string;
  /** 动态编排的步骤序列（存在时优先于 workflowId 执行） */
  compose?: ComposedStep[];
  /** 更新项目总览的指定模块（基于最新资料 + 外部搜索重做） */
  refreshOverview?: { modules: OverviewModuleKey[]; focus?: string };
}

/**
 * 老张读用户指令，决定用哪个工作流，附上旁白。
 * 返回 { workflowId, narration }；无需工作流时 workflowId=null。
 */
export interface DirectorInput {
  command: string;
  projectName: string;
  projectDesc: string;
  /** 项目档案卡（关键事实，常驻） */
  factCard?: string;
  /** 全量已上传资料文本 */
  sourcesText?: string;
  /** 全量已有报告文本 */
  reportsText?: string;
  /** 完整团队对话历史 */
  historyText?: string;
  /** 固定流程当前阶段 id（约束总监只在本阶段行动，无权跳阶段） */
  currentStage?: string;
}

export async function directorPlan(model: LanguageModelV1, input: DirectorInput): Promise<DirectorPlan> {
  const result = await generateText({
    model,
    toolChoice: 'required',
    tools: {
      run_workflow: tool({
        description: '选择并触发一个现成的投资分析工作流',
        parameters: z.object({
          workflowId: z
            .enum(WORKFLOW_IDS)
            .describe('要触发的工作流 id'),
          narration: z
            .string()
            .describe('以老张口吻给用户的旁白，说明你在安排什么，40字以内，口语化'),
        }),
      }),
      compose_and_run: tool({
        description:
          '当现成工作流都不完全契合，或用户提出特定/组合诉求时，自定义编排：按执行顺序给出若干步骤，每步指定一名或多名专家（可并行）与本步侧重点。',
        parameters: z.object({
          narration: z.string().describe('以总监口吻的旁白，说明你将如何编排，40字内，口语化'),
          steps: z
            .array(
              z.object({
                agents: z.array(z.enum(AGENT_ENUM)).min(1).describe('本步参与的专家 id'),
                mode: z
                  .enum(['report', 'meeting'])
                  .optional()
                  .describe("report=各自写报告（默认）；meeting=开会讨论交锋"),
                parallel: z.boolean().optional().describe('report 模式下多名专家是否并行（默认顺序）'),
                focus: z.string().optional().describe('本步的侧重点/具体任务/会议议题，30字内'),
              }),
            )
            .min(1)
            .max(8)
            .describe('按执行顺序排列的步骤'),
        }),
      }),
      refresh_overview: tool({
        description:
          '当用户要求"更新/刷新项目总览"，或要求针对总览的某些方面（市场/团队/竞争/财务/风险等）重新调查时调用。会基于最新资料 + 外部搜索重做指定模块。',
        parameters: z.object({
          narration: z.string().describe('以老张口吻的旁白，40字内，口语化'),
          modules: z
            .array(z.enum(OVERVIEW_MODULE_KEYS))
            .min(1)
            .describe('要更新的总览模块；用户说"整体/全部更新"则列全部'),
          focus: z.string().optional().describe('本次更新的侧重点，30字内'),
        }),
      }),
      just_reply: tool({
        description: '用户只是在聊天/问问题，不需要触发任何分析任务，直接回复即可',
        parameters: z.object({
          reply: z.string().describe('老张的回复内容'),
        }),
      }),
    },
    system: `${PROMPTS.investment_director}

你是投资总监老张，负责理解用户意图并调度团队。你的判断分三类：
1. 用户想要某个标准分析任务，且现成工作流契合 → 调用 run_workflow，选最合适的 workflowId
2. 用户提出特定/组合诉求（如"先让技术和财务一起看，再让反对派挑刺"）→ 调用 compose_and_run，自定义编排专家步骤与侧重
3. 只是问问题或闲聊 → 调用 just_reply 直接回复（**你已掌握下方全部资料与历史，能答就直接答，切勿反过来索要已上传的 BP/资料**）

# 当前流程阶段（重要约束）
本项目固定流程停留在「${stageTitle(input.currentStage ?? 'background_check')}」阶段。流程由用户主导逐步推进，你**无权跳阶段**：
- 不要用 run_workflow 触发**其它阶段**的标准工作流——用户会自己点右侧「进入下一步」推进。若用户表达想推进，提示他点击「进入下一步」按钮即可。
- refresh_overview 只在「背景调查」阶段可用。
- 你仍可在**本阶段内**：just_reply 答疑、compose_and_run 做针对性补充分析、协助修改本阶段产物。

# 现成工作流
${WORKFLOW_LIST}

# 可调度的专家（compose_and_run 用）
${AGENT_LIST_TEXT}
${input.factCard ? `\n# 项目档案卡（关键事实）\n${input.factCard}\n` : ''}
# 已上传资料（完整）
${input.sourcesText || '（用户尚未上传资料）'}

# 团队已产出报告（完整）
${input.reportsText || '（暂无报告）'}
${input.historyText ? `\n# 近期团队对话\n${input.historyText}\n` : ''}`,
    prompt: `项目「${input.projectName}」（${input.projectDesc}）
用户最新消息：「${input.command}」`,
    maxTokens: 600,
    temperature: 0.4,
  });

  const call = result.toolCalls[0];
  if (!call) {
    return { workflowId: null, narration: '明白了，我来安排。' };
  }

  if (call.toolName === 'run_workflow') {
    return { workflowId: call.args.workflowId, narration: call.args.narration };
  }

  if (call.toolName === 'compose_and_run') {
    return {
      workflowId: null,
      narration: call.args.narration,
      compose: call.args.steps.map((s) => ({ agents: s.agents, parallel: s.parallel, focus: s.focus, mode: s.mode })),
    };
  }

  if (call.toolName === 'refresh_overview') {
    return {
      workflowId: null,
      narration: call.args.narration,
      refreshOverview: { modules: call.args.modules as OverviewModuleKey[], focus: call.args.focus },
    };
  }

  if (call.toolName === 'just_reply') {
    return { workflowId: null, narration: call.args.reply };
  }

  return { workflowId: null, narration: '明白了。' };
}

/** 关键词兜底（无 LLM key 时） */
export function directorKeywordFallback(command: string): DirectorPlan {
  const t = command.toLowerCase();
  if (t.includes('初筛')) return { workflowId: 'preliminary_screening', narration: '好的，我让小林做初筛分析。' };
  if (t.includes('尽调') || t.includes('调查')) return { workflowId: 'due_diligence', narration: '好，启动五专家并行尽调。' };
  if (t.includes('综合') || t.includes('可投')) return { workflowId: 'investment_analysis', narration: '让刘老师做综合投资价值分析。' };
  if (t.includes('质疑') || t.includes('风险') || t.includes('反对')) return { workflowId: 'devils_advocate', narration: '让老周从失败视角做风险质疑。' };
  if (t.includes('投委') || t.includes('决策') || t.includes('投票')) return { workflowId: 'ic_decision', narration: '召开投委会，让老陈主持决策。' };
  if (t.includes('财务') || t.includes('现金')) return { workflowId: 'due_diligence', narration: '好，安排五专家做完整尽调（含财务）。' };
  if (t.includes('技术') || t.includes('专利')) return { workflowId: 'due_diligence', narration: '好，小王会重点核验技术壁垒。' };
  if (t.includes('市场') || t.includes('竞品')) return { workflowId: 'due_diligence', narration: '好，小李会做市场与竞争调研。' };
  if (t.includes('备忘') || t.includes('待办') || t.includes('memo') || t.includes('报告')) return { workflowId: 'gen_memo', narration: '好，我来整合各报告生成投资待办事项。' };
  if (t.includes('ppt') || t.includes('演示')) return { workflowId: 'gen_ppt', narration: '好，为你生成 IC 路演 PPT。' };
  if (t.includes('全流程') || t.includes('全部') || t.includes('一键')) return { workflowId: 'full_analysis', narration: '收到，启动全流程分析。' };
  return { workflowId: null, narration: '明白了，有什么具体的分析任务我可以帮你安排。' };
}
