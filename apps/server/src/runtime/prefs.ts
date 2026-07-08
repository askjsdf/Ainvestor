/**
 * 账号级投资偏好（纯 markdown，用户手填）。
 * - 未设置时回退到 DEFAULT_INVESTMENT_PREFS（保证分析上下文总有一份基线偏好）。
 * - 分析时经 renderPrefsForContext 拼进 factCard，喂给各专家做判断/打分的机构视角。
 */
import { eq } from 'drizzle-orm';
import { db, schema } from '../db';
import { config } from '../config';

/** 初始模板：一份通用早期科技 VC 的投资偏好，用户可自行改写 */
export const DEFAULT_INVESTMENT_PREFS = `# 投资偏好

> 这是本机构的投资偏好，AI 分析与打分时会将其纳入考量。请按自己机构的实际情况修改。

## 一、阶段与规模
- 主投阶段：天使 / Pre-A / A 轮为主，优质种子亦可
- 单笔投资额：500 万 ~ 3000 万人民币
- 领投/跟投：可领投，也接受跟投

## 二、赛道与主题
- 重点关注：硬科技（AI / 具身智能、半导体、新能源、先进制造）、企业服务、医疗健康
- 谨慎或回避：纯模式创新、重资产、政策高度不确定的领域，以及涉赌涉黄等合规红线

## 三、加分项（我们看重什么）
- 团队：创始人具备行业 know-how 与技术积累，核心团队完整、股权清晰
- 市场：TAM 足够大且增长明确，有真实付费需求
- 壁垒：技术 / 数据 / 牌照 / 网络效应等可持续壁垒
- 牵引：已有真实收入或标杆客户，商业化路径清晰
- 估值：与阶段、牵引相匹配，不盲目追高

## 四、减分项 / Red Flags（我们的顾虑）
- 创始人背景存疑、股权代持不清、重大历史纠纷
- 财务数据前后矛盾、关键指标含糊其辞
- 过度依赖单一大客户或单一渠道
- 赛道拥挤且无差异化、单位经济长期为负

## 五、退出与回报预期
- 期望 3-5 年内有明确的下一轮融资、并购或 IPO 路径
- 目标回报：单个项目具备 5-10 倍以上的潜在回报空间
`;

/** 读账号投资偏好（未设置→返回默认模板，保证 UI 与分析都有基线） */
export async function getInvestmentPrefs(orgId: string): Promise<string> {
  const [org] = await db
    .select({ p: schema.organizations.investmentPrefs })
    .from(schema.organizations)
    .where(eq(schema.organizations.id, orgId))
    .limit(1);
  const v = (org?.p ?? '').trim();
  return v || DEFAULT_INVESTMENT_PREFS;
}

/** 保存账号投资偏好（空串则清空，回退默认） */
export async function setInvestmentPrefs(orgId: string, markdown: string): Promise<void> {
  await db
    .update(schema.organizations)
    .set({ investmentPrefs: markdown.trim() || null })
    .where(eq(schema.organizations.id, orgId));
}

/** 渲染成注入分析上下文的文本块（带说明头，按预算截断） */
export function renderPrefsForContext(markdown: string): string {
  const md = (markdown ?? '').trim();
  if (!md) return '';
  const cap = Math.min(2000, config.ctx.factCardChars);
  const body = md.length > cap ? md.slice(0, cap) + '\n…（已截断）' : md;
  return `# 本机构投资偏好（分析、判断与打分时纳入考量，代表出资方立场）\n${body}`;
}
