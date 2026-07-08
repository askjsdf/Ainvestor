# AInvestor · AI 对话架构重构方案

> 编制日期：2026-06-13
> 状态：设计已定稿，待执行
> 背景：前端协作版本把"工作流承载多 agent 协作"的主线冲淡，对话架构变乱（假私聊、伪线程、扇出式假协作）。本方案从顶层重立，统一重构。

---

## 0. 设计定稿（已拍板的关键决策）

| 决策 | 选定 |
|---|---|
| 总监动态编排自由度 | **全自由编排**：可任意组合"哪些专家·什么顺序·侧重什么"生成临时工作流 |
| 开会形态 | **真顺序讨论**：总监主持，专家依次发言、后者见前文可反驳/补充，总监汇总 |
| 私聊可见上下文 | **项目资料 + 本私聊历史 + 该专家自己的报告**（看不到别人私聊） |
| 团队群聊无 @ 时 | **默认发给总监** |

---

## 1. 核心模型：两个完全隔离的「对话域」

```
项目
├── 团队群聊 (conversation kind='team')   1 个/项目
│     • 共享上下文：任何 agent 发言/写报告都注入 群聊近期历史 + 资料 + 已有报告
│     • 用户发言：无 @ → 总监；@某专家 → 该专家在群里直接答（不触发流程）
│     • 仅总监可：编排工作流（内置/动态）、派活、开会
│     • 工作流执行、报告产出、会议讨论 全部呈现在这条共享时间线
│
└── 私聊 (conversation kind='private', agentId=X)   每专家 1 条/项目（懒创建）
      • 上下文独立：资料 + 本私聊历史 + 该专家报告
      • 多轮、有记忆；不涉及工作流、不派活
      • 用户要求时，专家可单独写私有文档
```

**隐喻**：团队群聊=舞台（共享、可编排）；私聊=小黑屋（隔离、纯咨询）。

---

## 2. 数据模型改动

> 两处 schema 要同步：drizzle [packages/db/src/schema.ts](../packages/db/src/schema.ts) 与建表 SQL [packages/db/src/client.ts](../packages/db/src/client.ts)。

### 2.1 新增 `conversations` 表
```
id           text PK
projectId    text
kind         text   'team' | 'private'
agentId      text?  仅 private：对应专家
createdAt    timestamp
```
约束：每项目恰好 1 条 team；private 按 (projectId, agentId) 懒创建唯一。

### 2.2 `chat_messages` 增列
- `conversationId text NOT NULL`（FK，路由核心）
- `mentions jsonb`（`AgentId[]`，团队 @ 提及）
- `agentId` 仅保留"agent 作者身份"语义，**不再当路由标记**。

### 2.3 `reports` / `deliverables` 增列
- `conversationId text?`：区分团队产出 vs 私聊私有产出（null=团队/历史）。

### 2.4 迁移（demo-data-v3 已有数据）
- 每项目建 team conversation；
- 旧 `chat_messages.conversationId` ← team；`reports.conversationId` ← team。

---

## 3. 事件协议改动（前后端契约）

[packages/shared/src/events.ts](../packages/shared/src/events.ts)：下行事件需携带 **`conversationId`**，前端据此把消息/ token 路由到正确对话：
- `chat.message` / `meeting.message` / `agent.token`（target='chat'）/ `agent.status`（speaking 归属）→ 加 `conversationId`。
- 报告类（agent.output / target='report'）仍按 reportId 路由，附带可选 conversationId。

---

## 4. 后端重构

### 4.1 会话服务（新 `runtime/conversations.ts` 或并入 orchestrator）
- `ensureTeamConversation(projectId)`
- `ensurePrivateConversation(projectId, agentId)`
- `loadHistory(conversationId, limit)`：供注入上下文

### 4.2 路由（替换现有 commands / agent-chat）
| 新入口 | 处理 |
|---|---|
| `POST /projects/:id/team/messages` `{text, mentions?}` | 写入 team；路由见 4.3 |
| `POST /projects/:id/private/:agentId/messages` `{text}` | 写入 private；走 4.4 |
| `GET /projects/:id/conversations` | 列出 team + 已存在 private |
| `GET /projects/:id/conversations/:cid/messages` | 拉某会话历史 |
| `POST /projects/:id/workflows/:wid`（保留） | 内置工作流按钮，跑在 team |

### 4.3 团队消息处理 `handleTeamMessage(projectId, text, mentions)`
1. 持久化用户消息（team, mentions）。
2. **无 mention 或 @总监** → `directorTurn`：调 director 决策
   - `just_reply` → 总监群里回复
   - `run_workflow` → 跑内置工作流
   - `compose_and_run` → **动态工作流**（见 5）
3. **@某非总监专家** → 对每个被 @ 的专家 `expertReplyInTeam`：带**共享上下文**（群聊近期历史+资料+已有报告）在群里直接回答，**不触发流程、不派活**。
4. 仅总监有编排/派活权限——硬编码在路由层，不暴露给专家路径。

### 4.4 私聊处理 `handlePrivateMessage(projectId, agentId, text)`
- 注入：资料 + 本私聊历史 + 该专家报告。
- 多轮回答；若用户要求写文档 → 产出 `deliverable`（conversationId=该私聊）。
- 全程不碰工作流。

---

## 5. 总监全自由动态编排（启用 compose_and_run）

[packages/agents/src/director.ts](../packages/agents/src/director.ts) 已预留 `compose_and_run`，本次实现：
- director 决策结果扩为三态：
  ```
  { kind: 'reply',    narration }
  { kind: 'workflow', workflowId, narration }
  { kind: 'compose',  steps: ComposedStep[], narration }
  ```
- `ComposedStep`：`{ agents: AgentId[], mode: 'report'|'meeting', focus?: string, parallel?: boolean }`
- 新增"动态工作流"构造：把 compose 结果转成临时 `WorkflowDef`，复用现有 [WorkflowRunner](../apps/server/src/runtime/runner.ts) 执行（runner 已按 WorkflowDef 跑）。
- `focus` 注入到该步 agent 的 user prompt（"本次侧重：…"）。
- 安全栏：steps 里的 agent 必须是合法 AgentId；步数上限（防失控）。

---

## 6. 真·会议（顺序讨论）

[packages/shared/src/workflows.ts](../packages/shared/src/workflows.ts) 新增 step 类型 `meeting`：
```
{ type:'meeting', agents:AgentId[], topic?, rounds?:1 }
```
runner 新增 `executeMeeting`：
1. 总监/会议管理开场（topic + 已有上下文）。
2. 按顺序逐个专家发言：context = 资料 + 上游结论 + **本次会议已发言内容（累积）** → 生成发言 → `emit meeting.message`（conversationId=team）。
3. （可选多轮）。
4. 总监汇总收尾。
- 接通现在死着的 `emitChat(..., meeting=true)` / `meeting_manager` / `meeting.message`。
- 新增 `runAgentMeetingTurn`（agents 包）：短发言、可见前文、可表态/反驳。

---

## 7. 前端重构

### 7.1 store [workstationStore.ts](../apps/web/src/store/workstationStore.ts)
- 用 `teamChat: ChatMessage[]` + `privateChats: Record<AgentId, ChatMessage[]>` + `activeConversation: {kind:'team'|'private', agentId?}` 替换"扁平 chat + 伪线程过滤"。
- `handleEvent` 按事件 `conversationId` 分发到对应桶。
- **删除**：`threads/openConversation/sendToActiveThread` 扇出、`全员对话`、按 agentId 过滤同数组的 hack。

### 7.2 视图
- **团队群聊** [ChatView](../apps/web/src/pages/Workstation/ChatView.tsx)：渲染 team 时间线 + 报告卡片混排；输入支持 **@提及**（@昵称 → mentions）。
- **私聊** [AgentInspector](../apps/web/src/pages/Workstation/AgentInspector.tsx)：读 `privateChats[agentId]` 的真私聊；输入 → `/private/:agentId/messages`。
- 命令栏占位文案按当前对话域动态变化（团队="对总监说…"，私聊="问 X 专家…"）。

### 7.3 client [RealClient.ts](../apps/web/src/services/real/RealClient.ts)
- 新增 `sendTeamMessage(projectId, text, mentions)`、`sendPrivateMessage(projectId, agentId, text)`、`listConversations`、`listConversationMessages`。
- 删除旧 `sendCommand` 扇出语义、`chatWithAgent` 直接落 team 的行为。

---

## 8. 执行阶段（建议顺序）

| 阶段 | 内容 | 产物可验证点 |
|---|---|---|
| **P0 地基** | shared 类型 + events 加 conversationId + DB schema/SQL + 迁移 | typecheck 通过、库能起、旧数据归 team |
| **P1 双域路由** | conversations 服务 + team/private 路由 + 团队@/私聊隔离 + 前端 store/视图最小打通 | 团队群聊与私聊真正隔离、私聊有记忆 |
| **P2 动态编排** | director compose_and_run + 动态工作流执行 | 总监能按任务临时编排专家序列 |
| **P3 真会议** | meeting step + executeMeeting + runAgentMeetingTurn | 群里看到专家顺序讨论 |
| **P4 收尾** | 删旧扇出/伪线程、占位文案、全链路 typecheck + 实测 | 端到端跑通 |

> P0+P1 是脊柱，先做。P2/P3 可独立增量上。

---

## 9. 被删除/废弃清单（防回潮）
- 前端"全员对话（协作）"扇出（同句话发 N 个独立 chatWithAgent）。
- `sendToActiveThread` 按参与者扇出逻辑。
- 用 agentId 当 user 消息路由标记 + 2 秒去重 hack。
- 前端 thread 过滤同一扁平数组的整套机制。
