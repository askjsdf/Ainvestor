# OpenClaw Office 实测报告（M6 研究阶段）

> 目的：读懂 OpenClaw Office「2D 办公室可视化」的运作机制，为 ① 集成其渲染层、② 设计我们自己的后端事件协议「有的放矢」。
> 源码：`_research/openclaw-office/`（已 gitignore），MIT 协议。
> 日期：2026-05-30

---

## 一、一句话结论

- **渲染层（SVG 等距办公室）与动画/布局算法库，跟它的 Gateway 协议是干净分层的、0% 耦合** → 可直接复用。
- **耦合点只在 `event-parser.ts` + `office-store.ts`**（强依赖它的事件枚举）→ 我们用一个 **Adapter** 把「我们的事件」翻译成它能吃的格式即可，渲染层不动。
- **最重要的设计启示**：**后端不需要下发角色坐标/移动指令**。办公室的工位分配、走动、"去会议室"全部是**前端根据语义事件自行推导**的。后端只发「谁在干什么、谁在和谁协作」，位置是前端的事。

---

## 二、渲染技术

**纯 SVG + CSS 动画**（不是 Canvas、不是游戏引擎）。视口 1200×700。

| 组件 | 职责 |
|---|---|
| `components/office-2d/FloorPlan.tsx` | 主画布：建筑外壳 + 4 区域底板 + 走廊 + 家具 + 工位 + 连线 |
| `office-2d/DeskUnit.tsx` | 工位（桌+椅+头像）`<g>` 组 |
| `office-2d/AgentAvatar.tsx` | 角色头像（确定性 SVG）+ 状态色 + `requestAnimationFrame` 走动动画（上下 bob + 缩放） |
| `office-2d/ConnectionLine.tsx` | Agent 间协作连线（二次贝塞尔 + 虚线流动动画） |
| `overlays/SpeechBubble.tsx` | 发言气泡（HTML 叠加层，支持 Markdown） |

**空间模型**：4 个区域 `desk`(固定工位) / `meeting`(会议区) / `hotDesk`(临时工位) / `lounge`(休息区)，中间走廊连接，右下角是入口。

> 对我们的意义：我们的「总监室/初筛位/尽调区/决策区/会议室」可直接映射到它的 zone 概念。

---

## 三、下行事件协议（它的 Gateway 怎么驱动前端）

核心结构 `AgentEventPayload`：
```ts
{ runId, seq, stream, ts, data, sessionKey }
```
`stream` 枚举：`lifecycle | tool | assistant | error | item | plan | approval | command_output | patch | thinking | compaction`

| stream | data 关键字段 | → Agent 视觉状态 |
|---|---|---|
| `lifecycle` phase=start/thinking | — | thinking |
| `lifecycle` phase=end | — | idle（清空工具+气泡） |
| `tool` phase=start | name, args | tool_calling |
| `assistant` | text | speaking（冒气泡） |
| `error` | message | error |
| `thinking` | text | thinking |

其它实时通道：`agent / chat / presence / health / heartbeat / cron / shutdown`。

> 对比我们的协议（`agent.status / agent.token / agent.output / meeting.message / blocker.raised / run.started …`）：**语义高度重合**。我们的 `agent.status` ≈ 它的 lifecycle+tool 派生状态；`agent.token` ≈ chat delta / assistant；`meeting.message` ≈ assistant。映射很自然。

---

## 四、数据流与「角色移动」机制（最关键的学习）

```
Gateway(WS) → ws-client → event-parser(解析stream) → office-store(processAgentEvent)
   → agent-reducer(改 status/tool/speech) → React 组件读 store 重渲染
```

**位置与移动，全在前端推导**：
- `lib/position-allocator.ts`：按 `agentId` hash 分配固定工位；会议座位按圆周等角分布；休息区有预定义锚点。**坐标是前端算的**。
- `lib/movement-animator.ts`：纯算法——路径规划（同区直线 / 跨区经走廊门 / 跨臂过中心）、按距离插值、`WALK_SPEED=120 SVG/s`。**与协议 0 耦合**。
- `store/meeting-manager.ts`：**前端定时检测「协作链接强度」自动把相关 Agent 聚到会议室**（`detectMeetingGroups` → `moveToMeeting` → `startMovement`），最小停留 10s 后走回工位。

**「走到会议室」是怎么发生的**：后端从没发过"去会议室"指令。它只是发了 Agent A 调用 `sessions_send`(A2A 协作工具) 指派 Agent B → 前端据此建立 A↔B 协作链接 → 定时器检测到链接 → 自动安排两人走到会议桌。

> **这条是给我们后端设计的金句**：
> **后端只发语义事件（谁活跃、谁在调工具、谁和谁协作），不发坐标。前端办公室自己负责"摆人 + 走路 + 开会"。**
> 落到我们的协议：尽调阶段 5 个专家并行 = 5 个 agent.status active；投委会 = 给这些 agent 打上"协作/会议"信号（我们已有 `meeting.message`，可再加一个轻量的"协作组"语义），办公室自动把他们聚到会议室。

---

## 五、它的 mock 怎么造事件（对我们 MockClient 的印证）

`gateway/mock-adapter.ts` 用 `setTimeout + randRange` 按时序吐事件：lifecycle start → assistant → tool → assistant → lifecycle end，并用共享 `sessionKey` 模拟 A2A 协作。

> 这跟我们 M4 的 `engine.ts` 思路**完全一致**（脚本化定时吐事件）。说明我们的 mock 架构是对的。

---

## 六、可复用性 & 集成方案

| 层 | 文件 | 与协议耦合 | 处理 |
|---|---|---|---|
| 渲染 | FloorPlan / AgentAvatar / 家具 / 连线 / 气泡 | 0% | **直接搬，不改** |
| 动画/布局 | movement-animator / position-allocator | 0% | **直接搬，不改** |
| 存储 | office-store | 中（事件处理逻辑） | 轻改 or wrapper |
| 事件解析 | event-parser | 高（强绑 stream 枚举） | 写我们自己的 parser |
| 适配 | adapter / ws-adapter / mock-adapter | 100% | **写 CustomAdapter** |

**推荐：Adapter 模式**——写一个 `OurEventsAdapter`，把我们的 `AgentEvent` 翻译成它的 `AgentEventPayload`，复用它的 store + 渲染层。我们的中栏 `OfficeView` 占位组件换成它的 `FloorPlan`。

**两种集成路线：**
- **路线 A（快，1-2 天）**：把 office-2d 渲染组件 + 两个算法库 + office-store + event-parser 整体搬进 `apps/web`，写一个 adapter 把我们 store 里的 `agentRuntimes` 映射成它的 store 输入。改动集中、渲染零改。
- **路线 B（更干净，3-5 天）**：只搬「渲染组件 + 算法库」，丢弃它的 store/parser，直接让组件读**我们自己的** workstation store（把 agent 位置/状态选择器适配过去）。更彻底地去 OpenClaw 依赖，但要重写位置/移动的接入。

**我的建议**：先**路线 A** 把它在我们工作台里真正跑起来看效果（验证观感与性能），再视情况重构为路线 B。

---

## 七、对 2.0 后端设计的直接影响（回填架构用）

1. **事件协议已被验证可行**：我们的 `AgentEvent` 与成熟产品高度同构，方向正确。
2. **后端不管位置**：编排器只需广播「agent 状态 + 协作关系」，前端办公室自渲染。→ 可给协议补一个轻量的「协作/会议分组」语义事件（如 `collaboration.linked` 或复用 `meeting.message` 的参与者字段）。
3. **zone 语义**：我们的 11 角色已带 `zone` 字段，与它的区域模型对得上，集成时直接复用。
4. **流式**：assistant/chat delta = 我们的 `agent.token`，逐字流式机制一致。
