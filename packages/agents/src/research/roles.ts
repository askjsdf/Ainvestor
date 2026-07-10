/**
 * 角色 → deep research 目标实例化。
 * 每个角色 = 研究目标(objective) + 写作模版(writeInstruction) + 工具偏好 + 预算。
 * system = 角色人设(PROMPTS) + 通用研究框架。背景调查/对话写报告也可借用此处工厂。
 */
import type { AgentId } from '@ainvestor/shared';
import { PROMPTS } from '../prompts';
import { REPORT_TITLES } from '../schema';
import type { ResearchBudget, ResearchGoal } from './types';

const RESEARCH_FRAME = `
# 工作方式（Deep Research）
你是一个会主动调研的分析专家：先规划要查证的关键问题，再调用工具收集证据（**内部资料优先**：先读项目背景调查总览、BP 资料、上游专家报告；外部 web 搜索仅用于补缺），最后基于证据写作并标注来源。论断要有依据、可追溯；缺乏证据处如实标注为推断或资料缺口。`;

/** 默认预算（云端 DeepSeek）。maxSteps≥框架维度数；maxToolCalls=全局上限；toolCallsPerStep=每维度上限。 */
const DEFAULT_BUDGET: ResearchBudget = { maxSteps: 10, maxToolCalls: 100, toolCallsPerStep: 8, maxTokens: 6000 };

interface RoleSpec {
  objective: string;
  writeInstruction: string;
  /** 固定分析框架（≈报告章节）。规划只为每维度出本项目方向，不下钻 */
  framework: string[];
  preferredTools: string[];
  budget?: Partial<ResearchBudget>;
}

const DEFAULT_FRAMEWORK = ['核心事实核验', '行业与市场', '竞争与壁垒', '风险', '综合判断'];

const ROLE_SPECS: Partial<Record<AgentId, RoleSpec>> = {
  preliminary_screening: {
    objective:
      '对项目做快速但全面的初筛：团队、市场、产品/技术、商业模式、壁垒、风险逐项查证，识别最关键的亮点与硬伤，给出关注度与下一步建议（不替投资人裁决投/不投）。',
    writeInstruction:
      '输出《初筛评估报告》。结构：一句话综合判断与下一步建议（继续深入 / 重点核实 / 审慎观察，作为分析参考而非裁决）→ 核心亮点(2-3)→ 关键硬伤/疑点(2-3)→ 分维度简评(团队/市场/产品/商业模式/风险)→ 待尽调澄清清单。控制 1200-1600 字。',
    framework: ['团队', '市场与赛道', '产品与技术', '商业模式与牵引', '竞争与壁垒', '风险与合规', '综合判断'],
    preferredTools: ['read_overview_module', 'search_sources', 'web_search'],
  },
  tech_savvy_master: {
    objective:
      '评估技术的先进性与壁垒：核心技术路线、与主流方案的差异、专利与团队技术背景、技术成熟度(TRL)、可被证伪的壁垒点与替代风险。',
    writeInstruction:
      '输出《技术先进性研究报告》。结构：技术路线概述 → 壁垒分析(可证伪)→ 专利与团队技术力 → 成熟度与工程化风险 → 替代/被颠覆风险 → 结论。对行业技术现状/对比用 [n] 标注外部来源。1200-1800 字。',
    framework: ['技术路线', '壁垒与可证伪性', '专利与团队技术力', '成熟度与工程化', '替代/被颠覆风险', '结论'],
    preferredTools: ['read_overview_module', 'web_search', 'search_sources'],
  },
  business_analyst: {
    objective:
      '评估商业模式与牵引：如何赚钱、客户与付费意愿、单位经济(毛利/复购/获客)、当前牵引数据的真实性与可持续性、规模化路径。',
    writeInstruction:
      '输出《商业模式创新性研究报告》。结构：商业模式拆解 → 单位经济分析 → 牵引数据核验 → 规模化与护城河 → 风险 → 结论。1200-1800 字，关键外部对标用 [n]。',
    framework: ['商业模式拆解', '单位经济', '牵引数据核验', '规模化与护城河', '风险', '结论'],
    preferredTools: ['read_overview_module', 'search_sources', 'web_search'],
  },
  market_researcher: {
    objective:
      '市场与竞争深度调研：市场规模(TAM/SAM/SOM，自上而下×自下而上交叉验证)、增长驱动与政策、竞争格局与头部玩家、本项目的差异化定位与份额空间。',
    writeInstruction:
      '输出《市场深度调研报告》。结构：市场规模(交叉验证，标注口径)→ 增长驱动与政策 → 竞争格局(头部玩家+融资)→ 差异化定位与份额空间 → 风险 → 结论。市场数据、竞品、政策必须用 [n] 标注来源。1400-2000 字。',
    framework: ['市场规模(TAM/SAM/SOM)', '增长驱动与政策', '竞争格局', '差异化定位与份额', '风险', '结论'],
    preferredTools: ['read_overview_module', 'web_search', 'search_sources'],
    budget: { toolCallsPerStep: 10 },
  },
  legal_expert: {
    objective:
      '法务与合规风险调研：股权结构与历史沿革、资质牌照、知识产权归属、数据合规与行业监管、潜在诉讼与对赌风险。',
    writeInstruction:
      '输出《法务深度调研报告》。结构：股权与主体 → 资质与知识产权 → 数据合规与监管 → 重大风险与对赌 → 结论与待补尽调材料。监管/政策依据用 [n]。1000-1600 字。',
    framework: ['股权与主体', '资质与知识产权', '数据合规与监管', '重大风险与对赌', '结论与待补材料'],
    preferredTools: ['read_overview_module', 'search_sources', 'web_search'],
  },
  financial_analyst: {
    objective:
      '财务与估值调研：历史与预测财务、单位经济(LTV/CAC/毛利/回本周期)、现金跑道、本轮估值合理性(用可比交易/可比公司做估值锚)。',
    writeInstruction:
      '输出《财务深度调研报告》。结构：财务概览 → 单位经济 → 现金跑道与融资需求 → 估值分析(可比交易锚定)→ 风险 → 结论。可比交易/估值数据用 [n] 标注来源。1200-1800 字。',
    framework: ['财务概览', '单位经济', '现金跑道与融资需求', '估值锚定(可比交易)', '风险', '结论'],
    preferredTools: ['read_overview_module', 'web_search', 'search_sources'],
  },
  investment_analyst: {
    objective:
      '综合投资价值分析：整合各专家尽调结论，交叉印证，提炼共识与分歧，回应背景调查暴露的矛盾与缺口，形成整体投资逻辑与综合评估（提供判断与建议，不替投资人裁决投/不投）。',
    writeInstruction:
      '输出《综合投资价值分析报告》。结构：投资逻辑一句话 → 共识(强支撑点)→ 分歧/未决项(分歧矩阵)→ 关键风险与缓释 → 估值与条款建议 → 综合判断与建议(可含倾向性参考，注明仅供参考)。综合上游报告，必要外部佐证用 [n]。1600-2200 字。',
    framework: ['投资逻辑', '共识(强支撑点)', '分歧/未决项', '关键风险与缓释', '估值与条款', '综合判断与建议'],
    preferredTools: ['read_upstream_report', 'read_overview_module', 'web_search'],
    budget: { maxTokens: 8000 },
  },
  devils_advocate: {
    objective:
      'Failure-First 质疑：以投资失败为前提反推，找出最可能让本项目失败的致命假设；用行业失败案例/暴雷/同类项目阵亡做 base-rate 校准；明确列出"什么证据会推翻投资逻辑"。',
    writeInstruction:
      '输出《反对派质疑报告》。结构：致命假设(3-5，按杀伤力排序)→ 行业失败 base-rate(同赛道阵亡/暴雷案例)→ 每条假设的证伪条件 → pre-mortem(假设两年后失败的剧本)→ 给投委会的警示。失败案例/行业数据务必 [n] 标注。1400-2000 字。',
    framework: ['致命假设', '行业失败 base-rate', '证伪条件', 'pre-mortem 剧本', '给投委会的警示'],
    preferredTools: ['web_search', 'read_upstream_report', 'read_overview_module'],
    budget: { toolCallsPerStep: 10 },
  },
  investment_manager: {
    objective:
      '投委会综合研判：整合全部尽调与质疑，做多视角权衡，给出结构化的分析、投资建议与下一步计划（可含倾向性参考，但不替投资人裁决投/不投），并指出关键待验证项、推进前提、估值区间与关键条款。',
    writeInstruction:
      '输出《投资分析与建议书》。结构：综合判断(一句话，作为参考非裁决；可注明偏积极/中性/审慎的倾向)→ 核心理由(亮点与顾虑并列)→ 四方视角小结 → 关键风险与应对 → 下一步计划(待验证项/建议动作/推进前提/优先级)→ 供参考的估值与份额、关键条款(仅在有意推进时参考)。综合上游，必要外部佐证用 [n]。1200-1800 字。',
    framework: ['综合判断', '核心理由(亮点与顾虑)', '四方视角小结', '关键风险与应对', '下一步计划', '供参考的估值与条款'],
    preferredTools: ['read_upstream_report', 'read_overview_module'],
    budget: { maxTokens: 7000 },
  },
};

// ─── 投资待办事项（Next Action Memo）──────────────────────────────────────────
// gen_memo 阶段专用的 objective/writeInstruction 覆盖：把尽调结论转成「可执行清单」，
// 而非再出一份《投资分析与建议书》（那是投委会研判 ic_decision 的产物）。不动共享角色人设。
export const NEXT_ACTION_MEMO_OBJECTIVE =
  '把全部尽调与背景调查结论，转化为一份可执行的《投资待办事项（Next Action Memo）》：聚焦"接下来该验证什么、该做什么、什么条件下推进/暂缓"，给出具体的待办、访谈问题、资料清单与尽调节奏——不做投/不投的裁决。';

export const NEXT_ACTION_MEMO_INSTRUCTION = `输出《投资待办事项 · Next Action Memo》（严格 Markdown，多用表格；只给待办与建议，不做投/不投裁决）。严格按以下 0–9 板块与列头组织：

## 0. 当前项目状态
- 项目名称、当前阶段（初筛 / 深度尽调 / 合伙人讨论 / 暂缓跟进 / 进入投资备忘录准备，据实择一）
- AI 当前建议：建议继续跟踪 / 建议补充信息后再判断 / 暂不建议投入更多尽调资源（三选一，软性表述）
- 一句话理由

## 1. Top 5 关键待验证问题
表格列：优先级(P0/P1/P2) | 待验证问题 | 当前风险(高/中/低) | 需要补充的证据 | 建议验证方式

## 2. 下一步行动清单
表格列：动作 | 优先级 | 负责人 | 建议完成时间 | 预期输出

## 3. 下次访谈建议问题
### 3.1 创始人 / CEO（3–4 条：商业模式/增长/收入真实性/技术壁垒/融资用途）
### 3.2 CFO / 财务负责人（3–4 条：近 3 年财报/收入结构/回款/现金流与融资需求）
### 3.3 客户 / 合作方（3–4 条：真实使用频率/续约意愿/替代方案/涨价敏感度）

## 4. 资料补充清单
表格列：材料类型 | 是否必须(必须/建议/视项目而定) | 用途

## 5. 资料缺口确认
表格列：缺口类型 | 当前 AI 判断 | 需要人工确认的问题
（末尾另起一行「**投资经理补充说明：**」并留一处占位，供人工填写水下信息/非公开判断，后续将进入 Project Memory）

## 6. 推进 / 暂缓触发条件
- 建议继续推进的条件（3–4 条 bullet）
- 建议转为审慎或暂缓的信号（3–4 条 bullet）

## 7. 建议尽调节奏
表格列：时间(第 1–4 周) | 工作重点 | 目标

## 8. 估值与条款参考（仅供参考，进入明确推进阶段后再细化）
- 估值参考：可参考方法 / 当前不建议直接使用的方法 / 重点关注指标
- 条款建议：信息权、优先清算权、反稀释、股权回购或对赌、董事/观察员席位（均"视轮次与风险确定"，谨慎使用）

## 9. 投后赋能方向（仅供参考，进入推进阶段后再细化）
表格列：赋能方向 | 具体动作

要求：所有内容基于上游各专家报告与背景调查——第 1/4/5 节直接对应背景调查暴露的"资料缺口/矛盾"；待办要具体、可执行、可指派，不空泛；必要外部佐证用 [n] 标注。全文不出现"投/不投"的定性裁决。`;

/** 构造某角色的 deep research 目标。title/objective/writeInstruction 可被调用方覆盖；focus 为本次侧重（追加不替换）。 */
export function buildResearchGoal(
  agentId: AgentId,
  overrides?: { title?: string; objective?: string; writeInstruction?: string; focus?: string },
): ResearchGoal {
  const spec = ROLE_SPECS[agentId];
  const title = overrides?.title?.trim() || REPORT_TITLES[agentId] || '分析报告';
  const system = `${PROMPTS[agentId] ?? ''}\n${RESEARCH_FRAME}`;
  const focusSuffix = overrides?.focus?.trim() ? `\n本次侧重（请重点回应）：${overrides.focus.trim()}` : '';
  const objective =
    (overrides?.objective?.trim() || spec?.objective || `针对《${title}》，围绕本角色职责完成一次有据可查的深度调研与分析。`) + focusSuffix;
  const writeInstruction =
    (overrides?.writeInstruction?.trim() ||
      spec?.writeInstruction ||
      `输出《${title}》：结构清晰、洞察优先、对外部数据用 [n] 标注来源，1200-1800 字。`) + focusSuffix;
  return {
    agentId,
    title,
    objective,
    writeInstruction,
    system,
    framework: spec?.framework ?? DEFAULT_FRAMEWORK,
    preferredTools: spec?.preferredTools ?? ['read_overview_module', 'search_sources', 'web_search'],
    budget: { ...DEFAULT_BUDGET, ...(spec?.budget ?? {}) },
  };
}
