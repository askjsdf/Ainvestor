/**
 * 本地模型能力测试脚本
 * 测三个关键能力：① 报告正文生成  ② 结构化 JSON 评分  ③ Tool Calling（Director）
 * 运行：pnpm tsx scripts/test-local-model.ts
 */
import { streamText, generateObject, generateText, tool } from 'ai';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { z } from 'zod';

// ─── 配置 ─────────────────────────────────────────────────────────────────────
const BASE_URL = 'http://localhost:11434/v1';
const MODEL_ID = 'gemma3:12b';   // 先测 12b，可改成 gemma3:4b 对比
const TIMEOUT_MS = 120_000;

const provider = createOpenAICompatible({ name: 'ollama', baseURL: BASE_URL });
const model = provider(MODEL_ID);

// 模拟一份简单 BP 摘要（代替真实上传文件）
const MOCK_BP = `
项目名称：智途科技 (SmartRoute AI)
赛道：AI × 低空经济
融资轮次：Pre-A
项目简介：面向城市低空物流场景的自主导航软件平台，核心技术是多无人机协同调度算法（已授权专利2项）。
团队：CEO 李明，前大疆算法工程师；CTO 王刚，中科院无人机方向博士。
当前状态：已有3家物流公司POC，月 GMV 约 80 万元，ARR 跑通 960 万。
融资需求：融资 2000 万人民币，出让 15% 股权，Pre-A 估值 1.3 亿。
`.trim();

const SEP = '─'.repeat(60);

function log(title: string, content: string) {
  console.log(`\n${SEP}`);
  console.log(`▶ ${title}`);
  console.log(SEP);
  console.log(content);
}

// ─── 测试 1：报告正文流式生成 ─────────────────────────────────────────────────
async function testReportGeneration() {
  console.log('\n\n🧪 测试 1 / 3 — 报告正文生成（初筛）');
  console.log('模型：', MODEL_ID, '  接口：', BASE_URL);

  const SYSTEM = `你是投资机构的资深初筛专家（小林）。
投资偏好：AI、硬核科技、低空经济。底层逻辑："让靠谱的人做看上去不那么靠谱的事"。
解读 BP，输出《初筛评估报告》，包含：项目介绍、初筛分析（亮点/风险/符合度）、初步结论。
输出严格使用 Markdown（含小标题、表格、加粗），语言简练专业。`;

  const USER = `# 标的项目
${MOCK_BP}

请按你的角色职责，输出一份专业的《初筛评估报告》。`;

  const start = Date.now();
  let charCount = 0;
  let fullText = '';

  try {
    const stream = streamText({ model, system: SYSTEM, prompt: USER, maxTokens: 1200, temperature: 0.6 });
    process.stdout.write('\n[流式输出] ');
    for await (const delta of stream.textStream) {
      process.stdout.write(delta);
      charCount += delta.length;
      fullText += delta;
    }
    const elapsed = ((Date.now() - start) / 1000).toFixed(1);
    const tps = (charCount / parseFloat(elapsed)).toFixed(0);
    log('测试 1 结果', [
      `✅ 生成成功`,
      `字符数：${charCount}`,
      `耗时：${elapsed}s`,
      `速度：~${tps} char/s`,
      `前200字：${fullText.slice(0, 200).replace(/\n/g, ' ')}...`,
    ].join('\n'));
    return true;
  } catch (err) {
    log('测试 1 失败', `❌ ${String(err)}`);
    return false;
  }
}

// ─── 测试 2：结构化 JSON 评分 ────────────────────────────────────────────────
async function testStructuredOutput() {
  console.log('\n\n🧪 测试 2 / 3 — 结构化 JSON 评分');

  const ScoreSchema = z.object({
    scores: z.array(z.object({
      dimension: z.string(),
      weight: z.string().optional(),
      score: z.number().min(0).max(100),
    })).describe('各维度评分，每项 0-100'),
    radar: z.array(z.object({
      subject: z.string(),
      score: z.number().min(0).max(100),
    })).describe('雷达图，5-6个维度，0-100'),
    totalScore: z.number().min(0).max(100).describe('综合总分 0-100，不是10分制'),
    conclusion: z.string().describe('一句话核心结论，中文，30字内'),
  });

  const SYSTEM = `你是投资初筛专家。基于下面的项目信息，给出结构化评分。所有分数必须是0-100的整数。`;
  const USER = `项目信息：
${MOCK_BP}

请输出结构化评分，totalScore 必须是 0-100 之间的整数（不要输出 7.8 这样的10分制分数）。`;

  const start = Date.now();
  try {
    const { object } = await generateObject({
      model, schema: ScoreSchema, mode: 'json',
      system: SYSTEM, prompt: USER, maxTokens: 600, temperature: 0.2,
    });
    const elapsed = ((Date.now() - start) / 1000).toFixed(1);
    log('测试 2 结果', [
      `✅ JSON 解析成功`,
      `耗时：${elapsed}s`,
      `totalScore：${object.totalScore}`,
      `conclusion：${object.conclusion}`,
      `维度数：${object.scores.length}  雷达点数：${object.radar.length}`,
      `评分样本：${JSON.stringify(object.scores.slice(0, 3))}`,
      `雷达样本：${JSON.stringify(object.radar.slice(0, 3))}`,
    ].join('\n'));
    return true;
  } catch (err) {
    log('测试 2 失败', `❌ ${String(err)}`);
    return false;
  }
}

// ─── 测试 3：Tool Calling（Director 老张）────────────────────────────────────
async function testToolCalling() {
  console.log('\n\n🧪 测试 3 / 3 — Tool Calling（Director 路由）');

  const WORKFLOWS = [
    'preliminary_screening', 'due_diligence', 'investment_analysis',
    'devils_advocate', 'ic_decision', 'gen_memo', 'gen_ppt', 'full_analysis',
  ] as const;

  const testCases = [
    '帮我做一下初筛分析',
    '启动尽调，重点看技术和财务',
    '我想看看这个项目的投资风险',
  ];

  let passCount = 0;

  for (const command of testCases) {
    const start = Date.now();
    try {
      const result = await generateText({
        model,
        toolChoice: 'required',
        tools: {
          run_workflow: tool({
            description: '选择并触发一个投资分析工作流',
            parameters: z.object({
              workflowId: z.enum(WORKFLOWS).describe('工作流 id'),
              narration: z.string().describe('老张给用户的旁白，40字内，口语化'),
            }),
          }),
          just_reply: tool({
            description: '只是聊天，不触发工作流',
            parameters: z.object({ reply: z.string() }),
          }),
        },
        system: `你是投资总监老张。用户告诉你想做什么，你选择合适的工作流或直接回复。`,
        prompt: `用户说：「${command}」`,
        maxTokens: 200,
        temperature: 0.3,
      });

      const call = result.toolCalls[0];
      const elapsed = ((Date.now() - start) / 1000).toFixed(1);
      if (call) {
        console.log(`  ✅ "${command}"`);
        console.log(`     → 工具：${call.toolName}  参数：${JSON.stringify(call.args)}  耗时：${elapsed}s`);
        passCount++;
      } else {
        console.log(`  ⚠️  "${command}" — 未返回工具调用（耗时 ${elapsed}s）`);
      }
    } catch (err) {
      console.log(`  ❌ "${command}" — ${String(err).slice(0, 100)}`);
    }
  }

  log('测试 3 结果', passCount === testCases.length
    ? `✅ Tool Calling 全部通过 (${passCount}/${testCases.length})`
    : `⚠️  Tool Calling 部分通过 (${passCount}/${testCases.length})，Director 将降级为关键词路由`);
  return passCount > 0;
}

// ─── 主入口 ───────────────────────────────────────────────────────────────────
async function main() {
  console.log('🚀 AInvestor 本地模型能力测试');
  console.log(`模型：${MODEL_ID}   接口：${BASE_URL}`);

  const t1 = await testReportGeneration();
  const t2 = await testStructuredOutput();
  const t3 = await testToolCalling();

  console.log(`\n${'═'.repeat(60)}`);
  console.log('📊 测试汇总');
  console.log(`  报告生成：    ${t1 ? '✅ 通过' : '❌ 失败'}`);
  console.log(`  结构化评分：  ${t2 ? '✅ 通过' : '❌ 失败'}`);
  console.log(`  Tool Calling：${t3 ? '✅ 通过' : '❌ 失败（降级为关键词）'}`);

  if (t1 && t2) {
    console.log('\n✅ 核心工作流（初筛/尽调/综合）可正常运行');
    if (!t3) console.log('⚠️  命令栏老张将用关键词兜底，非 LLM 智能路由');
  } else {
    console.log('\n❌ 基础能力未通过，建议换更大的模型或检查接口');
  }
  console.log('═'.repeat(60));
}

main().catch(console.error);
