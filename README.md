# AInvestor Demo

> VC 投资机构 AI 辅助项目分析系统 — 多 Agent 协作尽调演示

---

## 目录

- [项目简介](#项目简介)
- [系统要求](#系统要求)
- [快速开始](#快速开始)
  - [Windows](#windows)
  - [macOS / Linux](#macos--linux)
- [使用指南](#使用指南)
- [项目结构](#项目结构)
- [配置说明](#配置说明)
- [跨电脑部署](#跨电脑部署)
- [常见问题](#常见问题)
- [技术架构](#技术架构)

---

## 项目简介

AInvestor Demo 是一个基于多 Agent 协作的 AI 投资分析系统演示项目。系统模拟 VC 投资机构的工作流程，由多个 AI Agent 角色协作完成项目初筛、深度尽调、投资决策等任务。

### 核心功能

| 功能 | 说明 |
|------|------|
| **初筛分析** | 快速评估项目投资价值 |
| **深度尽调** | 技术/业务/市场/法务/财务 五专家顺序分析 |
| **综合投资分析** | 多维度综合评分 |
| **反对派质疑** | Benchmark 式挑战检验 |
| **投委会决策** | 最终投资决策建议 |
| **文档生成** | 自动生成投资备忘录 Word / IC PPT |

---

## 系统要求

| 组件 | Windows | macOS / Linux |
|------|---------|---------------|
| **操作系统** | Windows 10/11 | macOS 12+ / Ubuntu 20.04+ |
| **Node.js** | 项目自带便携版，无需安装 | 需自行安装 Node.js ≥ 20 |
| **包管理器** | pnpm（install.bat 自动安装） | pnpm（install.sh 自动安装） |
| **AI 模型** | [LM Studio](https://lmstudio.ai/) + 本地模型 | 同左 |
| **浏览器** | Chrome / Edge 最新版 | 同左 |
| **网络** | 首次安装需联网下载依赖 | 同左 |

### 推荐模型

| 模型 | 大小 | 适用场景 |
|------|------|----------|
| `qwen/qwen3.6-35b-a3b` | ~20GB | 推荐，分析质量最佳 |
| `google/gemma-4-e4b` | ~8GB | 轻量，快速响应 |
| `meta-llama/llama-4-maverick` | ~25GB | 英文能力强 |

> ⚠ 模型越大，单次分析耗时越长。建议使用 20GB 以下的模型。

---

## 快速开始

### Windows

1. **安装 LM Studio**
   - 下载并安装 [LM Studio](https://lmstudio.ai/)
   - 搜索并下载推荐模型（如 `qwen/qwen3.6-35b-a3b`）
   - 加载模型 → 点击 **Start Server**（默认端口 1234）

2. **安装项目依赖**（只需一次）
   ```
   双击 install.bat
   ```
   等待 5-15 分钟，安装完成后自动创建配置文件。

3. **启动程序**
   ```
   双击 start-demo.bat
   ```
   后端和前端将分别在新窗口启动，8 秒后自动打开浏览器。

4. **登录系统**
   - 浏览器访问：`http://localhost:5273`
   - 邮箱：`admin@ainvestor.ai`
   - 密码：`ainvestor2024`

### macOS / Linux

1. **安装 Node.js ≥ 20**
   ```bash
   # macOS (Homebrew)
   brew install node@20

   # Ubuntu/Debian
   curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
   sudo apt-get install -y nodejs
   ```

2. **安装 LM Studio**
   - 从 [lmstudio.ai](https://lmstudio.ai/) 下载 macOS/Linux 版
   - 下载并加载推荐模型
   - 点击 **Start Server**

3. **安装项目依赖**（只需一次）
   ```bash
   chmod +x install.sh start-demo.sh
   ./install.sh
   ```

4. **启动程序**
   ```bash
   ./start-demo.sh
   ```
   浏览器将自动打开 `http://localhost:5273`

5. **登录系统**
   - 邮箱：`admin@ainvestor.ai`
   - 密码：`ainvestor2024`

---

## 使用指南

### 典型演示流程

```
创建项目 → 上传BP → 初筛分析 → 启动尽调 → 综合投资分析 → 投委会决策 → 生成文档
  (1分钟)   (1分钟)   (2-3分钟)   (10-15分钟)    (2-3分钟)      (1-2分钟)     (1分钟)
```

### 各阶段说明

| 阶段 | Agent | 耗时（估算） | 输出 |
|------|-------|-------------|------|
| **初筛分析** | 初筛专家 | 2-3 分钟 | 初筛报告 + 雷达图 |
| **启动尽调** | 技术→业务→市场→法务→财务 | 10-15 分钟 | 5 份专业尽调报告 |
| **综合投资分析** | 综合分析师 | 2-3 分钟 | 综合评分报告 |
| **反对派质疑** | 反对派（Benchmark） | 1-2 分钟 | 质疑与风险清单 |
| **投委会决策** | 投委会主席 | 1-2 分钟 | 最终决策建议 |
| **生成备忘录** | 系统 | 1 分钟 | Word 文档下载 |
| **生成 PPT** | 系统 | 1 分钟 | PowerPoint 下载 |

### 命令栏使用

在底部输入框可以直接输入自然语言指令，投资总监老张会理解你的意图并触发对应工作流：

```
"启动尽调"
"做个综合投资分析"
"生成投资备忘录"
"我要看投委会决策"
```

### 设置页面

在设置页面可以：
- 切换本地/云端模型
- 修改 LM Studio 服务器地址
- 更换模型名称

---

## 项目结构

```
AInvestor-Demo/
├── apps/
│   ├── server/          # 后端服务（Hono + WebSocket）
│   │   ├── src/
│   │   │   ├── runtime/     # 工作流引擎 & Agent 调度
│   │   │   ├── http/        # REST API 路由
│   │   │   ├── events/      # 事件总线（WebSocket 推送）
│   │   │   ├── db.ts        # 数据库操作
│   │   │   └── config.ts    # 环境变量配置
│   │   ├── .env.local       # 本地配置（需自行创建）
│   │   └── .env.local.example  # 配置模板
│   └── web/             # 前端（React 19 + Vite + TailwindCSS）
│       ├── src/
│       │   ├── pages/       # 页面组件
│       │   ├── store/       # Zustand 状态管理
│       │   └── services/    # API 客户端
│       └── vite.config.ts
├── packages/
│   ├── shared/          # 共享类型和常量
│   │   └── src/
│   │       ├── agents.ts    # Agent 元数据定义
│   │       ├── workflows.ts # 工作流定义
│   │       └── domain.ts    # 领域模型
│   ├── agents/          # AI Agent 执行逻辑
│   │   └── src/
│   │       ├── prompts.ts   # Agent 系统提示词
│   │       ├── agent.ts     # Agent 报告生成器
│   │       ├── model.ts     # LLM 模型工厂
│   │       └── director.ts  # 投资总监路由决策
│   └── db/              # 数据库 schema（Drizzle ORM + PGlite）
├── install.bat          # Windows 安装脚本
├── install.sh           # macOS/Linux 安装脚本
├── start-demo.bat       # Windows 启动脚本
├── start-demo.sh        # macOS/Linux 启动脚本
├── package.bat          # Windows 打包脚本
├── package.sh           # macOS/Linux 打包脚本
├── README.md            # 本文件
└── 使用说明.md          # 中文使用说明
```

---

## 配置说明

### 环境变量（`apps/server/.env.local`）

```bash
# LLM 提供商（lm-studio = 本地模型）
LLM_PROVIDER=lm-studio

# 模型名称（需与 LM Studio 中加载的模型一致）
LLM_MODEL=qwen/qwen3.6-35b-a3b

# API Key（本地模型不需要真实 Key）
LLM_API_KEY=lm-studio

# LM Studio Local Server 地址
LLM_BASE_URL=http://127.0.0.1:1234/v1

# 数据存储目录（删除则每次重启清空数据）
DATA_DIR=./demo-data
```

### 调优参数

如需调整 Agent 输出质量和速度，可修改以下文件：

| 文件 | 参数 | 说明 |
|------|------|------|
| `apps/server/src/runtime/orchestrator.ts` | `maxTokens` | 本地/云端输出 token 上限 |
| `apps/server/src/runtime/orchestrator.ts` | `maxParallel` | 最大并行 Agent 数 |
| `packages/shared/src/workflows.ts` | `parallel` | 尽调是否并行（true/false） |
| `packages/agents/src/agent.ts` | 输出要求 | 报告字数、详细程度 |

---

## 跨电脑部署

### 方法一：打包 zip（推荐）

在开发机上运行打包脚本：

**Windows:**
```batch
双击 package.bat
```
生成 `../ainvestor-demo.zip`

**macOS/Linux:**
```bash
chmod +x package.sh
./package.sh
```
生成 `../ainvestor-demo.zip`

将 zip 文件复制到目标电脑，解压后按 [快速开始](#快速开始) 步骤操作。

打包脚本会自动排除：
- `node_modules/`（需在新电脑重新安装）
- `demo-data/`（演示数据不携带）
- `_research/`（研究文档不携带）
- `.git/`、`.cursor/`、`.codebuddy/` 等开发工具目录

### 方法二：直接复制文件夹

复制整个项目文件夹，然后在目标电脑上：

**Windows（目标电脑也是 Windows）：**
1. 确保 `node/` 目录包含 `node.exe`（便携版 Node.js）
2. 运行 `install.bat`（重新安装 pnpm 和依赖）
3. 运行 `start-demo.bat`

**macOS/Linux：**
1. 确保已安装 Node.js ≥ 20
2. 运行 `./install.sh`
3. 运行 `./start-demo.sh`

### 跨平台注意事项

| 问题 | 说明 |
|------|------|
| `node/` 便携版 | Windows 专用，macOS/Linux 需自行安装 Node.js |
| `.bat` 脚本 | Windows 专用，macOS/Linux 使用 `.sh` 脚本 |
| LM Studio | 两个平台都支持，需分别安装 |
| PGlite 数据库 | WASM 实现，跨平台兼容，数据文件可直接复制 |
| 路径分隔符 | `\` vs `/`，代码中已使用跨平台路径处理 |

---

## 常见问题

### Q: 启动后前端显示"无法连接后端"？
A: 检查后端窗口是否正常启动（无报错），确认后端运行在 3000 端口，未被防火墙拦截。

### Q: 尽调阶段非常慢？
A: 这是正常现象，5 个专家 Agent 需要依次生成报告。可通过以下方式加速：
- 使用更小的模型（如 `google/gemma-4-e4b`）
- 修改 `orchestrator.ts` 中 `maxTokens` 降低到 6000-8000
- 确保 LM Studio 使用 GPU 加速（非 CPU 模式）

### Q: LM Studio 连接失败？
A: 检查：
1. LM Studio 是否已启动 Local Server（点击 Start Server 按钮）
2. `.env.local` 中 `LLM_BASE_URL` 端口是否与 LM Studio 一致
3. 防火墙是否阻止了本地连接

### Q: 如何清空演示数据重新开始？
A: 删除 `apps/server/demo-data/` 文件夹，或在 `.env.local` 中删除 `DATA_DIR` 配置项。

### Q: 可以在云端部署吗？
A: 可以。修改 `.env.local` 中的 `LLM_PROVIDER` 为 OpenAI 兼容的云端 API，并填写对应的 API Key 和 Base URL。

### Q: pnpm install 失败？
A: 
- 检查网络连接（能否访问 npm registry）
- 尝试设置镜像：`pnpm config set registry https://registry.npmmirror.com`
- Windows 用户确保 `node/node.exe` 存在

---

## 技术架构

```
┌─────────────────────────────────────────────────────────┐
│                    浏览器 (React 19)                      │
│   localhost:5273                                         │
│   ┌─────────┐ ┌──────────┐ ┌────────┐ ┌───────────┐   │
│   │ 项目列表 │ │ 工作站面板 │ │ 报告  │ │ 交付物下载 │   │
│   └─────────┘ └──────────┘ └────────┘ └───────────┘   │
└──────────────────────┬──────────────────────────────────┘
                       │ WebSocket / REST
┌──────────────────────┴──────────────────────────────────┐
│                  后端 (Hono + tsx)                        │
│   localhost:3000                                         │
│   ┌──────────────┐ ┌────────────────┐ ┌─────────────┐  │
│   │ Orchestrator │ │ WorkflowRunner │ │  EventHub   │  │
│   │  (调度入口)   │ │  (工作流引擎)   │ │  (事件总线)  │  │
│   └──────┬───────┘ └───────┬────────┘ └──────┬──────┘  │
│          │                 │                  │          │
│   ┌──────┴─────────────────┴──────────────────┴──────┐  │
│   │              AI Agents 包                         │  │
│   │  ┌────────┐ ┌────────┐ ┌──────┐ ┌────────────┐  │  │
│   │  │Director│ │ Agent  │ │Model │ │  Prompts   │  │  │
│   │  │ 路由决策 │ │报告生成 │ │工厂  │ │  提示词    │  │  │
│   │  └────────┘ └────────┘ └──────┘ └────────────┘  │  │
│   └──────────────────────────────────────────────────┘  │
│                          │                               │
│                   ┌──────┴──────┐                        │
│                   │  PGlite DB  │  (嵌入式 PostgreSQL)    │
│                   └─────────────┘                        │
└──────────────────────┬──────────────────────────────────┘
                       │ HTTP (OpenAI 兼容 API)
┌──────────────────────┴──────────────────────────────────┐
│              LM Studio (本地 LLM 服务)                    │
│   http://127.0.0.1:1234                                  │
│   模型: Qwen 3.6 / Gemma / LLaMA ...                     │
└─────────────────────────────────────────────────────────┘
```

### 核心依赖

| 类别 | 技术 | 版本 |
|------|------|------|
| 前端框架 | React | 19 |
| 构建工具 | Vite | 6 |
| CSS | TailwindCSS | 4 |
| 后端框架 | Hono | 4 |
| TypeScript 运行时 | tsx | 4 |
| 数据库 | PGlite (WASM PostgreSQL) | - |
| ORM | Drizzle ORM | 0.38 |
| AI SDK | Vercel AI SDK | 4 |
| 图表 | Recharts | 2 |
| 文档生成 | docx + pptxgenjs | - |
| 状态管理 | Zustand | 5 |
| 包管理 | pnpm (workspace monorepo) | - |

---

## 许可证

本项目仅供演示和学习使用。

---

*最后更新：2026-06-03*
