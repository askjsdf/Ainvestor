export { createModel, type LlmConfig } from './model';
export {
  runAgentReport, type AgentReportCtx,
  runAgentChat, type AgentChatCtx,
  runAgentMeetingTurn, type AgentMeetingCtx,
  synthesizeMemo, buildDeck, type ProduceCtx,
  decideAgentAction, type AgentAction, type DecideCtx,
  generateFactCard,
} from './agent';
export { directorPlan, directorKeywordFallback, type DirectorPlan, type ComposedStep } from './director';
export { PROMPTS } from './prompts';
export { REPORT_TITLES } from './schema';
// 项目总览 / 背景调查
export { MODULE_CONFIGS, MODULE_KEYS, moduleConfig, type ModuleConfig, type FieldDef } from './overview/modules';
export { AnchorsSchema, ExtractSchema, SynthSchema } from './overview/schema';
export { runAnchors, runModuleAgent, type SearchHit, type SearchFn, type ModuleAgentOpts } from './overview/engine';
// 通用 deep research 引擎（计划卡 HITL + 有界工具循环）
export { planResearch, executeResearch, writeReport, type WriteResult } from './research/engine';
export { buildResearchGoal, NEXT_ACTION_MEMO_OBJECTIVE, NEXT_ACTION_MEMO_INSTRUCTION } from './research/roles';
export {
  RefCollector,
  type RefSource,
  type ResearchTool,
  type ResearchGoal,
  type ResearchPlan,
  type ResearchStep,
  type ResearchFinding,
  type ResearchExecution,
  type ResearchBudget,
  type OnResearchStep,
  type ResearchStepLog,
} from './research/types';
