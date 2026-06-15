# WorkflowRunner 数据结构 & 执行器设计

> 目标：用一套统一的数据结构描述"谁干什么、什么顺序、要什么材料"，
> 用一个通用执行器跑它。9 个固定工作流是代码写死的规格，老张组装的是动态规格，
> 两者走同一个执行器。
> 日期：2026-06-02

---

## 一、核心数据结构（3 层）

```
WorkflowDef          →  WorkflowStep[]   →  AgentId[]
（一个工作流的完整描述）  （一个工作流分几步）  （这步哪些人干）
```

### 1. WorkflowStep（一个步骤）

```ts
interface WorkflowStep {
  // 这步由哪些 agent 执行
  agents: AgentId[]

  // 这些 agent 是并行跑（同时）还是串行跑（依次）
  parallel: boolean

  // 这步需要从"已有产出"里读哪些作为输入材料
  // 'sources'         = 用户上传的项目文件
  // 'preliminary_screening' = 初筛专家的报告（按 agentId 引用）
  // 'tech_savvy_master'     = 技术尽调报告
  // ...以此类推，agentId 就是 key
  inputs: Array<'sources' | AgentId>
}
```

### 2. WorkflowDef（一个完整工作流）

```ts
interface WorkflowDef {
  id: string               // 'due_diligence'
  title: string            // '启动尽调'
  steps: WorkflowStep[]    // 按顺序执行的步骤列表

  // 可选：初筛门禁（分数未达到则终止）
  gate?: {
    after: AgentId         // 哪个 agent 产出后做判断
    minScore: number       // 归一化分数阈值（0-100）
    failMessage: string    // 门禁未过时说什么
  }
}
```

### 3. WorkflowRun（运行时实例，存库用）

```ts
interface WorkflowRun {
  id: string
  projectId: string
  workflowId: string
  status: 'running' | 'completed' | 'failed' | 'blocked_by_gate'
  currentStepIndex: number
  startedAt: string
  completedAt?: string
}
```

---

## 二、9 个固定工作流规格（代码写死，可靠的地基）

```
workflowId                    steps 描述
─────────────────────────────────────────────────────────
① preliminary_screening       步骤1: [小林], 串行, 需要[sources]

② due_diligence               步骤1: [小王,老李,小李,王律师,张财务], 并行,
                                      需要[sources, preliminary_screening]

③ investment_analysis         步骤1: [刘老师], 串行,
                                      需要[sources, preliminary_screening,
                                           tech_savvy_master, business_analyst,
                                           market_researcher, legal_expert,
                                           financial_analyst]

④ devils_advocate             步骤1: [老周], 串行, 需要[investment_analyst]

⑤ ic_decision                 步骤1: [老陈], 串行,
                                      需要[investment_analyst, devils_advocate]

⑥ gen_memo                   步骤1: [老张], 串行, 需要[所有已完成报告] → 产 Word

⑦ gen_ppt                    步骤1: [老张], 串行, 需要[所有已完成报告] → 产 PPT

⑧ gen_interview               步骤1: [小林], 串行,
                                      需要[sources, preliminary_screening] → 产访谈提纲

⑨ full_analysis               步骤1: 跑 ①
                              [门禁: preliminary_screening 分≥60 才继续]
                              步骤2: 跑 ②
                              步骤3: 跑 ③
                              步骤4: 跑 ④
                              步骤5: 跑 ⑤
                              步骤6: 跑 ⑥
```

---

## 三、WorkflowRunner 执行器（伪代码，清晰版）

```
WorkflowRunner.run(def, projectId):

  创建 WorkflowRun 记录，广播 run.started 事件

  for each step in def.steps:

    1. 解析输入
       inputs = {}
       for each key in step.inputs:
         if key == 'sources':
           inputs.sources = 从 DB 取该项目所有已解析文件文本
         else:
           inputs[key] = 从 DB 取 agentId=key 的已完成报告（markdown+结论）

    2. 执行 agents
       if step.parallel:
         await Promise.all(step.agents.map(agentId => runAgent(agentId, inputs)))
       else:
         for each agentId in step.agents:
           await runAgent(agentId, inputs)  // 上一个结果可追加进下一个输入

    3. 门禁检查（如果当前步骤后有 gate）
       score = 取 gate.after 这个 agent 产出的 totalScore（归一化）
       if score < gate.minScore:
         广播 gate_blocked 事件
         return  // 终止，后续步骤不跑

  广播 run.completed 事件，更新项目 stage / aiConfidence / radar


runAgent(agentId, inputs):
  广播 agent.status('scanning')
  context = 拼接 inputs 里的所有文本 + 该 agent 的人设 prompt
  广播 agent.status('writing')
  stream = LLM.streamText(context)              // 流式生成报告正文
  for each token: 广播 agent.token(delta)        // 前端逐字显示
  structured = LLM.generateObject(markdown)     // 抽取评分/雷达/结论
  report = { markdown, scores, radar, conclusion, status:'ready' }
  存库 → 广播 agent.output(report)
  广播 agent.status('done')
```

---

## 四、老张的两个工具（Director Agent）

老张是一个**带工具的普通 Agent**，他的工具就是：

### 工具 1：run_workflow（触发现成工作流）

```ts
tool: run_workflow
参数: {
  workflowId: string  // 从 9 个 id 里选一个
  reason?: string     // 老张解释为什么要跑这个（写进聊天）
}
效果: 调用 WorkflowRunner.run(WORKFLOWS[workflowId], projectId)
小模型友好: 只是从枚举里选一个 id，不需要复杂推理
```

### 工具 2：compose_and_run（临时组装工作流）

```ts
tool: compose_and_run
参数: {
  title: string          // 这个工作流叫什么
  steps: {
    agents: AgentId[]    // 这步谁干
    parallel: boolean    // 并行还是串行
    inputs: string[]     // 用什么材料
  }[]
}
效果: 动态构建一个 WorkflowDef，交给同一个 WorkflowRunner 跑
小模型降级: 小模型不擅长组装，降级为只用 run_workflow 选现成的
```

老张的**系统 prompt** 里告诉他：
> 你有 9 个现成工作流工具（列表+描述），以及一个"自由组装"工具。
> 用户说什么你判断该用哪个，调用工具，然后告诉用户你在安排什么。
> **你不自己写报告，你只调工具、协调、最后整合。**

---

## 五、数据流图（完整一遍）

```
用户上传 BP
    │
    ▼
[sources 存库]
    │
    ├─── 用户点按钮 ───────────────────────────────────┐
    │    WorkflowRunner.run(WORKFLOWS['due_diligence']) │
    │                                                   │
    └─── 用户@老张 ───────────────────────────────────┐ │
         老张 LLM 理解意图                             │ │
         tool_call: run_workflow('due_diligence')       │ │
         WorkflowRunner.run(同上)  ◄────────────────────┘─┘
                    │
                    ▼
            Step 1: 解析输入
            取 sources + preliminary_screening 报告
                    │
                    ▼
            Step 2: 并行跑 5 个 Agent
            ┌──小王──┬──老李──┬──小李──┬──王律师──┬──张财务──┐
            │  写    │  写    │  写    │   写    │   写    │
            └──┬─────┴──┬─────┴──┬─────┴───┬─────┴───┬─────┘
               │        │        │          │         │
               └────────┴────────┴──────────┴─────────┘
                                    │
                    每个 agent 产出存库 + WS 事件广播
                                    │
                    前端办公室动画 / 聊天流 / 报告面板 / 产出物
```

---

## 六、这套设计的边界（哪些不在这里）

| 不在这里 | 在哪里 |
|---|---|
| Agent 人设 prompt 内容 | packages/agents/src/prompts.ts（不动） |
| LLM 流式/结构化调用细节 | packages/agents/src/agent.ts（不动） |
| WS 事件广播 | apps/server/src/events/hub.ts（不动） |
| 前端办公室/聊天 | apps/web/（不动） |
| DB 表结构 | packages/db/src/schema.ts（reports 表不动，新增 workflow_runs） |

**改动集中在**：
- `packages/shared/src/workflows.ts` — 从只有 id/标题 → 加 steps 规格
- `apps/server/src/runtime/orchestrator.ts` — 大部分替换为 WorkflowRunner
- `packages/agents/src/` — 新增 director.ts（老张的工具定义）

---

## 七、待你确认的 3 个问题

1. **`full_analysis`（⑨一键全流程）是"把前 5 个工作流依次 run"，还是独立定义 steps？** 建议：`full_analysis.steps` 引用其他工作流 id，Runner 支持工作流嵌套（`{ workflow: 'due_diligence' }` 作为一步），这样改单个工作流会自动反映到全流程里。

2. **老张工具化后，他在命令栏说话是"先工具调用拿到 workflowId，再说话"，还是"先说话、然后后台触发"？** 建议：先出 tool_call（前端立刻能看到他在安排什么），同时流式打出一句旁白，Runner 在后台跑——体验更好，清晰可观察。

3. **`compose_and_run`（自由组装）要在这次实现吗？** 建议：这次只实现 `run_workflow`（选现成的），`compose_and_run` 留接口但暂不开放——先把地基建稳，下次加。
