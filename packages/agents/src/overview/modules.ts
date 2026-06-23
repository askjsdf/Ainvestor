/**
 * 项目总览 —— 10 个模块的配置（锁定版字段表，作为数据）。
 * 通用引擎 engine.ts 读这份配置驱动"抽取 → 搜索 → 对账"，差异全在这里。
 * 字段元数据：type（类型）/ verifiable（是否触发外部搜索）/ viz（可视化类型）。
 */
import type { OverviewAnchors, OverviewModuleKey, OverviewViz } from '@ainvestor/shared';

export type FieldType =
  | 'text' | 'enum' | 'number'
  | 'list' | 'people' | 'equity' | 'pctArr' | 'yearsArr' | 'ip' | 'events';

export type VizType = OverviewViz['type'];

export interface FieldDef {
  id: string;
  label: string;
  type: FieldType;
  /** 是否可外部验证：true 才触发搜索；false（私有信息）只走 BP 线 */
  verifiable: boolean;
  /** 可视化类型；不填=纯文字 */
  viz?: VizType;
  /** 给抽取/对账模型的字段级提示（可选） */
  hint?: string;
}

export interface ModuleConfig {
  key: OverviewModuleKey;
  label: string;
  icon: string;
  fields: FieldDef[];
  /** 用锚点拼基础搜索 query（仅在模块含 verifiable 字段时使用） */
  searchTemplates: (a: OverviewAnchors) => string[];
  /** 抽取阶段的模块级提示 */
  extractHint: string;
  /** 合成对账阶段的模块级提示 */
  synthHint: string;
}

const q = (s: string) => s.replace(/\s+/g, ' ').trim();
/** 检索主力锚点：优先用更具体的"产品品类"，回退到赛道 */
const cat = (a: OverviewAnchors) => a.category || a.sector || a.companyName;

export const MODULE_CONFIGS: ModuleConfig[] = [
  {
    key: 'positioning', label: '定位', icon: '🎯',
    fields: [
      { id: 'oneLiner', label: '一句话定位', type: 'text', verifiable: true },
      { id: 'sector', label: '赛道', type: 'text', verifiable: true, viz: 'tags' },
      { id: 'stage', label: '阶段', type: 'text', verifiable: false, hint: '成立年限 + 融资轮次' },
      { id: 'location', label: '地点', type: 'text', verifiable: true },
    ],
    searchTemplates: (a) => [q(`${cat(a)} 行业现状 发展`), q(`${a.companyName} 工商`)],
    extractHint: '提炼公司是做什么的、所在赛道、成立年限/轮次、所在城市。',
    synthHint: '核对公司是否真实存在（工商）、品类的行业定位与外部认知是否一致。',
  },
  {
    key: 'team', label: '团队', icon: '👥',
    fields: [
      { id: 'members', label: '核心成员', type: 'people', verifiable: true, viz: 'members' },
      { id: 'size', label: '团队规模', type: 'text', verifiable: true },
      { id: 'equity', label: '股权结构', type: 'equity', verifiable: true, viz: 'donut', hint: '股权结构（工商更准，web 常缺）' },
    ],
    searchTemplates: (a) => [q(`${a.companyName} 工商 法定代表人 注册资本 股东`)],
    extractHint: '列出创始人/核心成员（姓名·职务·背景亮点）、团队规模、股权结构。' +
      '为可核实的创始人提出"强消歧"人物 query：姓名 + 其知名机构/头衔（如「王巍 北航 具身智能研究院」「易宏宇 中星微」），避免只搜光名字（会串同名人）。',
    synthHint: '工商核法人/注册资本；创始人背景仅在搜索结果确指本人时才采信（同名易混，存疑则标缺口）。',
  },
  {
    key: 'product', label: '产品与技术', icon: '🛠️',
    fields: [
      { id: 'form', label: '产品形态', type: 'text', verifiable: false },
      { id: 'rdStage', label: '研发阶段', type: 'enum', verifiable: true, viz: 'stepper', hint: '概念/样机/上线/规模化 四选一' },
      { id: 'moat', label: '技术壁垒', type: 'text', verifiable: false },
      { id: 'ip', label: '知识产权', type: 'ip', verifiable: true, viz: 'ip', hint: '区分发明专利数与总数（抓注水）' },
    ],
    searchTemplates: (a) => [q(`${cat(a)} 技术方案 路线`), q(`${cat(a)} 核心技术 难点`)],
    extractHint: '产品形态、研发阶段（概念/样机/上线/规模化）、技术壁垒、知识产权（发明专利数 vs 总数）。',
    synthHint: '用品类技术情报给本公司技术做参照（典型路线/难点/成熟度），判断其技术是否可信/差异化；小公司专利通常搜不到，缺则缺口。',
  },
  {
    key: 'market', label: '市场', icon: '📈',
    fields: [
      { id: 'size', label: '市场规模', type: 'text', verifiable: true, hint: 'TAM/SAM + 口径（抓"偷换概念"）' },
      { id: 'growth', label: '增长率', type: 'text', verifiable: true },
      { id: 'customer', label: '目标客户', type: 'text', verifiable: false },
      { id: 'policy', label: '政策趋势', type: 'text', verifiable: true },
    ],
    searchTemplates: (a) => [q(`${a.sector} 市场规模`), q(`${cat(a)} 市场规模 增长率`), q(`${cat(a)} 行业 政策`)],
    extractHint: '市场规模（含口径）、增长率、目标客户、相关政策趋势。',
    synthHint: '用第三方真实规模核 BP 口径（警惕用大盘子套小赛道=偷换概念）；行业增速/政策写进背景。',
  },
  {
    key: 'competition', label: '竞争', icon: '🥊',
    fields: [
      { id: 'competitors', label: '主要竞品', type: 'list', verifiable: true, viz: 'table' },
      { id: 'diff', label: '差异化', type: 'text', verifiable: false },
      { id: 'landscape', label: '格局判断', type: 'text', verifiable: true },
    ],
    searchTemplates: (a) => [
      q(`${cat(a)} 主要厂商 竞争格局 头部企业`),
      ...(a.knownCompetitors[0] ? [q(`${a.knownCompetitors[0]} ${cat(a)} 融资`)] : [q(`${cat(a)} 龙头 上市公司`)]),
    ],
    extractHint: 'BP 自述的竞品与差异化、自称的优势/独家性。',
    synthHint: '用品类真实头部玩家补全竞品图谱（competitors 字段）；据此核 BP"唯一/独家"等说法。',
  },
  {
    key: 'businessModel', label: '商业模式', icon: '💰',
    fields: [
      { id: 'revenue', label: '收入来源', type: 'pctArr', verifiable: false, viz: 'donut' },
      { id: 'customerType', label: '客户类型', type: 'enum', verifiable: false, viz: 'tags', hint: 'toG/toB/toC' },
      { id: 'unitEcon', label: '单位经济', type: 'text', verifiable: false, hint: '客单/毛利/回款' },
    ],
    searchTemplates: (a) => [q(`${cat(a)} 商业模式 定价 租赁`)],
    extractHint: '收入来源及占比、客户类型(toG/B/C)、单位经济（客单/毛利/回款）。',
    synthHint: '公司自身收入是私有信息（靠 BP）；把品类典型商业模式/定价写进背景，作为参照。',
  },
  {
    key: 'traction', label: '牵引/进展', icon: '📊',
    fields: [
      { id: 'revenueHist', label: '历史营收', type: 'text', verifiable: true },
      { id: 'keyCustomers', label: '关键客户', type: 'list', verifiable: true },
      { id: 'milestones', label: '里程碑', type: 'events', verifiable: true, viz: 'timeline' },
      { id: 'scale', label: '规模指标', type: 'text', verifiable: true },
    ],
    searchTemplates: (a) => [q(`${cat(a)} 落地案例 应用场景`), q(`${a.companyName} 中标 合作 新闻`)],
    extractHint: '历史营收、关键客户/合同、发展里程碑（带年份）、规模指标。',
    synthHint: '公司动态有公开报道则核实；品类落地案例/采购方写进背景（市场成熟度）。',
  },
  {
    key: 'financials', label: '财务', icon: '🧾',
    fields: [
      { id: 'histFin', label: '历史财务', type: 'yearsArr', verifiable: false },
      { id: 'forecast', label: '财务预测', type: 'yearsArr', verifiable: false, viz: 'finance' },
      { id: 'grossMargin', label: '毛利率', type: 'number', verifiable: false },
    ],
    searchTemplates: (a) => [q(`${a.sector} 行业 毛利率 客单价`)],
    extractHint: '历史财务（营收/净利/现金流）、财务预测（逐年营收/净利率）、毛利率。',
    synthHint: '公司财务私有（靠 BP）；把品类经济性 benchmark（毛利率/客单价）写进背景，给 BP 财务一把尺。',
  },
  {
    key: 'funding', label: '融资诉求', icon: '🤝',
    fields: [
      { id: 'round', label: '本轮', type: 'text', verifiable: false, hint: '金额/估值/出让比例' },
      { id: 'use', label: '资金用途', type: 'pctArr', verifiable: false, viz: 'donut' },
      { id: 'history', label: '历史轮次', type: 'list', verifiable: true },
    ],
    searchTemplates: (a) => [q(`${cat(a)} 融资 投融资 2024 2025`), q(`${cat(a)} 估值 头部公司 融资`)],
    extractHint: '本轮融资（金额/估值/出让比例）、资金用途及占比、历史融资轮次。',
    synthHint: '本轮条款私有（靠 BP）；把赛道融资热度 + 可比公司估值/交易写进背景（给估值锚 + 判断时机）。',
  },
  {
    key: 'risk', label: '风险', icon: '🚩',
    fields: [
      { id: 'risks', label: '风险点', type: 'list', verifiable: true },
    ],
    searchTemplates: (a) => [q(`${cat(a)} 行业风险 商业化难点`), q(`${cat(a)} 监管 合规 数据安全`)],
    extractHint: 'BP 自陈的风险点。',
    synthHint: '把品类的行业风险/商业化难点/监管合规写进背景与外部线（BP 不会主动说的雷）；公司诉讼小公司多搜不到。',
  },
];

export const MODULE_KEYS = MODULE_CONFIGS.map((m) => m.key);
export function moduleConfig(key: OverviewModuleKey): ModuleConfig {
  const m = MODULE_CONFIGS.find((x) => x.key === key);
  if (!m) throw new Error(`unknown overview module: ${key}`);
  return m;
}
