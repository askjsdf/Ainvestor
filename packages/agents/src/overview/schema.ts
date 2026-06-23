/**
 * 项目总览引擎用到的 zod 输出 schema（喂给 generateObject）。
 * 为兼容 DeepSeek，字段用"数组 + id"形式（避免动态 key 对象），引擎再按 id 映射。
 */
import { z } from 'zod';

/** Bootstrap 锚点 */
export const AnchorsSchema = z.object({
  companyName: z.string().describe('公司全称'),
  founders: z.array(z.string()).describe('创始人/核心成员姓名'),
  products: z.array(z.string()).describe('主要产品/产品线'),
  category: z.string().describe('最贴切的"产品品类/赛道细分"，用于行业级检索，如"安保巡逻机器人""数字版权交易平台"'),
  sector: z.string().describe('所在赛道/行业（较宽）'),
  knownCompetitors: z.array(z.string()).describe('BP 中提到或可推断的竞品'),
});
export type AnchorsOut = z.infer<typeof AnchorsSchema>;

/** 阶段①：抽取 BP 线 + 规划查询 */
export const ExtractSchema = z.object({
  fields: z.array(
    z.object({
      id: z.string().describe('字段 id（取自给定列表）'),
      value: z.string().describe('从 BP/资料中提取的该字段内容；未披露写"未披露"'),
      page: z.number().int().optional().describe('该信息在 BP 的页码（PDF 页，封面=1）'),
      data: z.string().optional().describe('若该字段要求图表，按要求的 JSON 形状填写（字符串化 JSON）；否则留空'),
    }),
  ),
  queries: z.array(z.string()).describe('为核实/补全本模块需要的外部搜索 query（仅可外部验证字段）'),
});
export type ExtractOut = z.infer<typeof ExtractSchema>;

/** 阶段③：合成对账（外部线 + 状态 + 模块级行业背景）。url 只能取自喂入的搜索结果列表。 */
export const SynthSchema = z.object({
  fields: z.array(
    z.object({
      id: z.string(),
      extValue: z.string().describe('外部线结论；尽量写充分（1-2句，含数字/名称）；确无相关才留空'),
      url: z.string().optional().describe('引用来源 URL —— 只能是给定搜索结果里出现过的真实 URL'),
      status: z
        .enum(['verify', 'conflict', 'gap', 'bp', 'ext'])
        .describe('对账状态：印证/矛盾/缺口/仅BP/外部补充'),
    }),
  ),
  background: z.string().describe('模块级"外部行业背景"：2-4句、具体带数字的行业/品类/可比/政策情报，帮投资人快速理解；忽略错公司/错品类/无关结果；确无可用则留空'),
  backgroundUrls: z.array(z.string()).describe('background 引用的真实 URL（取自给定结果）'),
  followups: z.array(z.string()).optional().describe('需进一步追查的 query（最多触发 1 跳）'),
});
export type SynthOut = z.infer<typeof SynthSchema>;
