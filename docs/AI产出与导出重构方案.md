# AInvestor · 产出(Document)统一 + 能力工具化 + 导出 + 版本管理 重构方案

> 编制：2026-06-14 · 状态：设计定稿，待执行
> 目标：把"报告/产出物/格式"三层解耦；产出能力从固定流程解耦为 AI 可自主调用的工具；统一导出(Word/PDF/PPT)；引入版本管理。

## 0. 已定决策
1. **PPT 生成**：先做自研基线（结构化 deck → pptxgenjs），抽象 `DeckGenerator` 接口，预留接入外部 AI-PPT API；同时单列调研任务。
2. **版本归一**：默认 `(项目+专家+主题)`，但**新版 vs 新文档由 AI 判断用户意图**（生产时工具带 `supersedesDocumentId`），不写死代码规则。
3. **工具化一步到位**：包含每个 agent 的自主 tool-loop。
4. **导出全后端**：Word(docx)/PDF(pdfkit)/PPT(pptxgenjs)，**雷达图服务端渲成 PNG** 嵌入。

---

## 1. 统一内容模型：Document 取代 report+deliverable

### 1.1 新表 `documents`（迁移并取代 `reports`，废弃 `deliverables`）
```
id            text PK
project_id    text
kind          text     'report' | 'memo' | 'deck'
agent_id      text     作者
title         text     可自由命名（不再写死 REPORT_TITLES）
markdown      text     report/memo 正文；deck 可放概述
content       jsonb    deck 结构化幻灯片（DeckContent）；report/memo 为 null
scores        jsonb
radar         jsonb
total_score   real
conclusion    text
lineage_id    text     版本归组键
version       int      默认 1
is_latest     bool     该 lineage 最新版（便于聚合/列表）
run_id        text     可空
conversation_id text   可空（哪个会话产出，私聊产出用）
status        text     draft|streaming|ready|error
created_at / updated_at
```
- `DeckContent`(shared)：`{ slides: { title: string; bullets: string[]; note?: string }[] }`。

### 1.2 shared 类型
- 新增 `Document`、`DocumentKind`、`DeckContent`。
- `Report` 暂保留为 `Document` 的别名以降低改动面，迁移完成后移除。
- 事件 `AgentOutputEvent` 改携带 `document`（替代 `report`），`DeliverableUpdatedEvent` 废弃。

### 1.3 迁移（demo-data-v4，幂等）
- `reports` 行 → `documents`（kind='report'）。
- **存量版本归组**：同 `(project_id, agent_id)` 的多行按 `created_at` 排序，赋同一 `lineage_id`、递增 `version`、最新一条 `is_latest=true`。
- `deliverables`：旧的是 MemoryStorage 二进制（早已重启即失），不迁移；表停用。

### 1.4 受影响读写点（全部改指向 documents）
[schema.ts](../packages/db/src/schema.ts)·[client.ts](../packages/db/src/client.ts) 建表/迁移 · [db.ts](../apps/server/src/db.ts) DTO+迁移 · [hub.ts](../apps/server/src/events/hub.ts) 物化 · [runner.ts](../apps/server/src/runtime/runner.ts) · [runs.routes.ts](../apps/server/src/http/runs.routes.ts) 列表 · 前端 store/DocView/StudioPanel/AgentWorkCard/RealClient。

---

## 2. 能力工具化（核心）

### 2.1 工具注册表（packages/agents，新 `tools.ts`）
产出类（写 Document，emit 事件）：
- `write_report({ title, focus, supersedesDocumentId? })` → kind=report
- `synthesize_memo({ focus, supersedesDocumentId? })` → kind=memo（二次综合所有报告成**新内容**）
- `build_deck({ focus, supersedesDocumentId? })` → kind=deck（二次加工成结构化幻灯片）
读类：`read_sources()` / `read_documents({kind?})` / `read_conversation()`

实现要点：
- 把现有 `runAgentReport` 泛化为 `produceReport(agentId, {title, focus})`——标题/主题来自参数，删除对 `REPORT_TITLES` 的写死依赖（保留默认标题作兜底）。
- `synthesize_memo`/`build_deck` 由 `investment_manager`/`meeting_manager` 之类角色读取全部 ready documents 做综合。

### 2.2 版本判断（AI 决策，非代码规则）
- 任何产出工具被调用时，orchestrator 把**当前 documents 列表(id/title/version/lineage)** 注入调用上下文。
- 模型据**对话意图**决定：填 `supersedesDocumentId` = 视为该文档新版本（同 lineage、version+1、旧版 is_latest=false）；不填 = 新 lineage、version=1。
- 例：初筛出 v1 → 用户与初筛专家对话 → 用户说"优化下报告" → agent 自主调用 `write_report({supersedesDocumentId: v1})` → 自动成 v2。

### 2.3 两个调用入口，共用同一套工具
1. **固定工作流 = 工具调用脚本**：[workflows.ts](../packages/shared/src/workflows.ts) 的 step 从"硬编码报告"改为声明"某 agent 调某工具(带参)"。`gen_memo` step = `synthesize_memo`；`gen_ppt` step = `build_deck`；尽调 step = 各专家 `write_report`。保留为可靠预设。
2. **AI 自主调用**：
   - 总监 `compose_and_run`（已有）可下发"agent X 执行任务 T（可产出文档）"。
   - 团队/私聊：消息路由到目标 agent 后，跑**agentic turn**。

### 2.4 Agentic 运行时（一步到位）
- 新 `runAgentAgentic(agentId, task, ctx)`：用 AI SDK `generateText` + `tools` + `maxSteps`(多步工具循环)，agent 自主决定 read_* / 产出 / 直接回话。
- 接入 [orchestrator.ts](../apps/server/src/runtime/orchestrator.ts)：`handleTeamMessage`(@专家或总监派活) 与 `handlePrivateMessage` 在"需要产出"时走 agentic turn；纯问答仍走轻量 `runAgentChat`。
- 安全栏：maxSteps 上限、工具入参校验、单轮产出数上限；失败回退到纯回话。
- 注：工作流仍是**确定性脚本**（可靠），agentic 是**灵活补充**，二者共用工具实现。

---

## 3. 统一导出（全后端）

### 3.1 导出服务（apps/server/src/export/）
- `renderDocuments(docs: Document[], format)` → Buffer。
- **Markdown → AST → 中间块**（用 `marked`/`remark`），再分格式渲染，三格式排版一致：
  - Word(docx)：真 Table、加粗/斜体 TextRun、嵌套列表、代码块、标题。
  - PDF(pdfkit)：按中间块自绘排版。
  - PPT(pptxgenjs)：kind=deck 用 DeckContent 一页一映射；report/memo 分页。
- **雷达图 → PNG**：服务端渲染（候选依赖：`@napi-rs/canvas` 直接画雷达多边形，或 SVG+`resvg-js`）→ 嵌入三格式（PPT 也可用 pptxgenjs 原生 radar chart）。
- **导出前清洗**：把 DocView 的 JSON 代码块过滤逻辑抽到 shared util，导出/预览共用。

### 3.2 端点（即时生成，下掉旧两条）
- `GET /projects/:id/documents/:docId/export?format=word|pdf|ppt`（单篇/含 deck）
- `GET /projects/:id/export?scope=all&format=...`（整套打包）
- 移除 `/reports/:rid/export`、`/deliverables/:did/download` 及 MemoryStorage 导出依赖。

---

## 4. 前端

- **store**：documents 统一模型；`teamChat/privateChats` 不变；agentCards 关联 document。
- **DocView = 唯一查看+导出中心**：
  - report/memo 按 markdown 渲染；**deck 按幻灯片预览**（修复"DocView 不支持 PPT"）。
  - **版本切换器**（v2 ▾，可回看历史版本）。
  - 统一 `导出 ▾`：Word / PDF / PPT。
- **StudioPanel 产出物筐**：列每条 lineage 的最新版（标版本号）；`导出整套 ▾`；移除旧"生成文件→下载"两步。
- **RealClient/client**：`exportDocument(docId, format)`、`listDocuments`、`getDocumentVersions`、`exportBundle`。

---

## 5. PPT AI 生成（调研 + 可插拔）

- 基线：自研 `StructuredDeckGenerator`（AI 产 DeckContent → pptxgenjs）。先上、可控、离线可用。
- 抽象 `DeckGenerator` 接口，预留外部 AI-PPT：调研候选（如 Gamma / Tome / 讯飞智文 / API 化的开源方案），对比"质量 / API 可用性 / 成本 / 是否支持中文 / 能否传入我们的结构化内容"。
- 产出一份调研结论再定是否接入；接入时只换 generator 实现，上层不变。

---

## 6. 分期执行（按依赖，逐期可验证）

| 期 | 内容 | 验证点 |
|---|---|---|
| **P1** | documents 表 + shared 类型 + 迁移 + DTO/hub/runner/路由/前端 store 全部改指向 documents（行为先与现状等价） | typecheck 全绿；旧报告以 document 形式正常显示 |
| **P2** | 版本字段落地 + 存量归组 + DocView 版本切换 + 项目聚合取 is_latest | 同专家多次报告显示为 v1/v2 可切换 |
| **P3** | 工具注册表 + produceReport 泛化 + synthesize_memo/build_deck 二次综合 + 工作流改工具脚本 | gen_memo/gen_ppt 产出 AI 综合内容进筐 |
| **P4** | agentic 运行时：团队@专家/私聊可自主产出文档 + 版本由 AI 判断 | "初筛专家写份别的报告""优化成 v2"端到端可用 |
| **P5** | 统一导出服务(Word/PDF/PPT)+雷达图 PNG+markdown AST+DocView 导出+deck 预览 | 三格式导出、排版/表格/雷达图正确、无 JSON 夹带 |
| **P6** | PPT AI 调研 + 可插拔 DeckGenerator；收尾 typecheck + 实测 + 整理测试样例 | — |

> P1 是地基（数据模型统一），最伤筋动骨；P3/P4 是核心（工具化+自主+版本）；P5 解决导出体验。

## 7. 风险与注意
- documents 替换 reports 改动面大（事件/物化/前端多处）——P1 必须一次性改齐再 typecheck。
- agentic tool-loop 增加 LLM 调用次数与成本、可靠性依赖模型工具调用能力（DeepSeek 支持，director 已验证）；保留工作流确定性脚本兜底。
- 雷达图 PNG 需引入图像依赖（@napi-rs/canvas 或 resvg）——P5 时定。
- 迁移仅 demo-data-v4；注意 PGlite 不可并发访问（见 [[pglite-no-concurrent-access]]）。
