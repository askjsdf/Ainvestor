/**
 * 通用 deep research 引擎的类型契约。
 * 设计：计划即边界（plan-bounded）+ 预算护栏。引擎与工具解耦——
 * 工具由 server 侧实例化（绑定 projectId / db / 搜索），引擎只负责编排循环与写作。
 */
import type { z } from 'zod';
import type { AgentId } from '@ainvestor/shared';

/** 一条可引用来源 */
export interface RefSource {
  title: string;
  url: string;
  site?: string;
}

/**
 * 引用收集器：执行期工具把外部来源登记进来并拿到编号 [n]；
 * 工具在返回给模型的文本里直接嵌入 [n]，模型据此在结论里引用；最终 list() 即参考来源表。
 */
export class RefCollector {
  private byUrl = new Map<string, number>();
  private refs: { n: number; title: string; url: string; site?: string }[] = [];
  cite(s: RefSource): number {
    const url = (s.url || '').trim();
    if (!url) return 0;
    const ex = this.byUrl.get(url);
    if (ex) return ex;
    const n = this.refs.length + 1;
    this.byUrl.set(url, n);
    this.refs.push({ n, title: s.title || url, url, site: s.site });
    return n;
  }
  list() {
    return this.refs.slice();
  }
}

/** 引擎可调用的工具（由 server 注入；execute 已绑定上下文 + 引用收集器） */
export interface ResearchTool {
  name: string;
  description: string;
  parameters: z.ZodTypeAny;
  /** 返回喂给模型的文本（含已登记的 [n] 标记）；不应抛错（内部兜底为提示文本） */
  execute: (args: Record<string, unknown>) => Promise<string>;
}

/** 预算护栏（业务可控） */
export interface ResearchBudget {
  /** 研究计划最多几步 */
  maxSteps: number;
  /** 执行期总工具调用上限（硬护栏，防跑飞） */
  maxToolCalls: number;
  /** 每步最多几次工具调用 */
  toolCallsPerStep: number;
  /** 写作 token 上限 */
  maxTokens: number;
}

/** 角色目标：把一个 agent 实例化成一次 deep research 的「目标 + 模版 + 工具偏好 + 预算」 */
export interface ResearchGoal {
  agentId: AgentId;
  /** 报告标题 */
  title: string;
  /** 研究目标（驱动规划阶段） */
  objective: string;
  /** 写作模版/产出要求（驱动写作阶段） */
  writeInstruction: string;
  /** 固定分析框架（≈报告章节骨架）。规划阶段为每个维度生成本项目研究方向，不下钻细节 */
  framework: string[];
  /** system 提示（通常 = 角色人设 + 研究框架） */
  system: string;
  /** 建议优先使用的工具名（提示用） */
  preferredTools: string[];
  budget: ResearchBudget;
}

/** 研究计划的一步（= 框架维度 + 本项目研究方向） */
export interface ResearchStep {
  id: number;
  /** 固定框架维度名（锁定，不可改） */
  dimension?: string;
  /** 该维度针对本项目的研究方向（可编辑） */
  question: string;
  why?: string;
}

/** 研究计划（计划卡的数据来源） */
export interface ResearchPlan {
  title: string;
  steps: ResearchStep[];
  /** 来源范围（展示用，如 ["内部总览","web搜索"]） */
  sources: string[];
}

/** 一条调研发现（含模型在文本里写的 [n] 引用） */
export interface ResearchFinding {
  step: number;
  text: string;
}

/** 执行结果 */
export interface ResearchExecution {
  findings: ResearchFinding[];
  toolCalls: number;
}

/** 引擎进度回调（server 补 at 后转成 research.progress 事件） */
export type ResearchStepLog = { kind: 'info' | 'plan' | 'search' | 'synth' | 'done' | 'error'; text: string };
export type OnResearchStep = (s: ResearchStepLog) => void;
