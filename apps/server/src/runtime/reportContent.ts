import type { ScoreRow, RadarPoint } from '@ainvestor/shared';

interface ReportTpl {
  title: string;
  markdown: string;
  scores?: ScoreRow[];
  radar?: RadarPoint[];
  totalScore?: number;
  conclusion?: string;
}

const r = (subject: string, score: number): RadarPoint => ({ subject, score, fullMark: 100 });

export const REPORTS: Record<string, ReportTpl> = {
  screening: {
    title: '初筛评估报告',
    totalScore: 82,
    conclusion: '符合「AI+硬科技」投资偏好，团队与技术先进性突出，建议进入深度尽调。',
    scores: [
      { dimension: '问题定位', score: 8 },
      { dimension: '创业团队', score: 9 },
      { dimension: '产品方案', score: 8 },
      { dimension: '技术先进性', score: 9 },
      { dimension: '商业模式', score: 7 },
      { dimension: '市场调研', score: 7 },
      { dimension: '财务预测', score: 6 },
      { dimension: '法律分析', score: 7 },
    ],
    radar: [r('问题定位', 80), r('团队', 90), r('产品', 85), r('技术', 92), r('商业模式', 72), r('市场', 75)],
    markdown: `## 项目介绍
下一代工业自动化人形机器人，核心壁垒在自研高扭矩密度伺服电机与一体化 AI 控制单元。

## 初筛评估分析
- **核心问题**：工业场景柔性自动化的"最后一公里"，刚需明确。
- **主要风险**：核心零部件单一供应商依赖；量产爬坡能力待验证。
- **政策方向**：符合"智能制造 + 人形机器人"国家战略。

## 初步筛查结论
1. **做什么**：面向工业制造的通用人形机器人本体 + 控制系统。
2. **投资亮点**：伺服电机自研 IP、团队工程化能力强。
3. **投资风险**：供应链韧性、研发烧钱率偏高。

综合 **82 分**（满分 120），建议进入深度尽调。`,
  },

  tech: {
    title: '技术先进性研究报告',
    totalScore: 84,
    conclusion: '有较强技术护城河，可战术投资。核心专利质量高，短期内大厂难以追平。',
    scores: [
      { dimension: '技术壁垒强度', weight: '25%', score: 88 },
      { dimension: '技术可替代性风险', weight: '20%', score: 78 },
      { dimension: '数据壁垒', weight: '15%', score: 70 },
      { dimension: '工程成熟度', weight: '15%', score: 82 },
      { dimension: '技术创新实质性', weight: '10%', score: 85 },
      { dimension: '技术团队能力', weight: '10%', score: 90 },
    ],
    radar: [r('壁垒', 88), r('抗替代', 78), r('数据', 70), r('工程', 82), r('创新', 85), r('团队', 90)],
    markdown: `## 一、技术定位
属**硬科技突破型**：解决高扭矩密度与热管理的真问题，技术门槛高。

## 二、底层技术拆解
- 核心算法：自研力控 + 模型预测控制，非开源框架微创新。
- 数据资产：已积累 12 万小时工况数据，初步形成飞轮。

## 三、技术壁垒真实性
- 复制成本：资金/时间/人才三高，大厂 12 个月内难追平。
- 替代风险：基础模型短期无法替代专用力控。

## 四、核心风险矩阵
| 风险 | 等级 | 概率 |
| --- | --- | --- |
| 可复制风险 | 中 | 低 |
| 替代风险 | 低 | 低 |

综合 **84/100**：强技术优势，可战术投资。`,
  },

  business: {
    title: '商业模式创新性研究报告',
    totalScore: 78,
    conclusion: '商业模式创新性 7.8/10，盈利路径清晰，客户付费意愿真实。',
    scores: [
      { dimension: '问题解决', weight: '15%', score: 8 },
      { dimension: '商业模式创新性', weight: '15%', score: 8 },
      { dimension: '商业闭环', weight: '15%', score: 7 },
      { dimension: '市场潜力', weight: '15%', score: 8 },
      { dimension: '竞争壁垒', weight: '10%', score: 8 },
      { dimension: '客户定位', weight: '10%', score: 7 },
    ],
    radar: [r('问题', 80), r('创新', 80), r('闭环', 70), r('潜力', 80), r('壁垒', 80), r('客户', 72)],
    markdown: `## 产品定义
工业人形机器人本体 + 控制系统，按"硬件 + 软件订阅"双轮收费。

## 产品解决的刚需
1. 用工荒：替代高危/重复工位。
2. 柔性产线：快速换线、按需部署。

## 商业模式分析
- 营收：硬件毛利 35% + 软件订阅毛利 80%。
- 盈亏平衡：预计第 30 个月，装机 1200 台。

## 投资建议
商业模式创新性 **7.8/10**，变现路径清晰，建议推进。`,
  },

  market: {
    title: '市场深度调研报告',
    totalScore: 80,
    conclusion: '市场真实存在且高增长，SOM 约 48 亿，政策+技术双驱动。',
    scores: [
      { dimension: '市场真实性', weight: '15%', score: 9 },
      { dimension: '市场容量结构', weight: '15%', score: 8 },
      { dimension: '增长确定性', weight: '20%', score: 8 },
      { dimension: 'PMF验证程度', weight: '20%', score: 7 },
      { dimension: '竞争格局', weight: '15%', score: 7 },
      { dimension: '政策风险', weight: '5%', score: 9 },
    ],
    radar: [r('真实性', 90), r('容量', 80), r('增长', 80), r('PMF', 70), r('竞争', 70), r('政策', 90)],
    markdown: `## 一、市场真实性验证
强刚需、高频、高损失型问题，用户付费意愿明确。

## 二、市场容量（TAM / SAM / SOM）
- TAM：工业自动化 1.2 万亿
- SAM：人形机器人 800 亿
- SOM（3-5 年）：约 **48 亿**

## 三、增长确定性
政策强驱动 + 技术成熟度跨越拐点，趋势型增长。

综合 **80 分**：市场容量与增长均达投资标准。`,
  },

  legal: {
    title: '法务深度调研报告',
    totalScore: 72,
    conclusion: '可投但需整改：存在一处早期代持，建议交割前还原。无致命法律风险。',
    scores: [
      { dimension: '股权结构', weight: '35%', score: 7 },
      { dimension: '团队法律绑定', weight: '25%', score: 8 },
      { dimension: '知识产权', weight: '25%', score: 8 },
      { dimension: '合规风险', weight: '15%', score: 7 },
    ],
    radar: [r('股权', 70), r('绑定', 80), r('IP', 80), r('合规', 70), r('治理', 75), r('税务', 78)],
    markdown: `## 法务总体结论
**可投但需整改**。创始人实际控制权清晰，核心技术归公司所有。

## 股权结构评估
- ⚠️ 发现一处早期代持（占股 3%），建议交割前还原。
- 创始团队签署股东协议，含 4 年 vesting。

## 知识产权评估
核心专利 8 项归属公司，无前公司侵权风险。

## 合规风险
非强监管行业，暂无牌照要求。

法务评分 **7.2/10（★★★★★★★☆☆☆）**：投资前整改。`,
  },

  finance: {
    title: '财务深度调研报告',
    totalScore: 70,
    conclusion: '财务健康度 B 级：单位经济成立，Runway 14 个月，建议进入条款谈判。',
    scores: [
      { dimension: '数据真实性与合规', weight: '30%', score: 8 },
      { dimension: '单位经济模型', weight: '20%', score: 7 },
      { dimension: '现金流与生存能力', weight: '20%', score: 6 },
      { dimension: '资产负债风险', weight: '15%', score: 7 },
      { dimension: '增长质量与资本效率', weight: '15%', score: 7 },
    ],
    radar: [r('真实性', 80), r('单位经济', 70), r('现金流', 60), r('负债', 70), r('增长', 70), r('效率', 72)],
    markdown: `## 一、投资结论摘要
- 财务健康度评级：**B**
- 最大风险点：现金流 Runway 偏紧（14 个月）。
- 建议进入条款谈判：**是**

## 二、三大报表穿透
- 毛利率：38%，趋势向上。
- 经营现金流：仍为负，但转正在即。
- 真实 Burn Rate：约 480 万/月。

## 三、红线检查
- 无隐藏债务 ✅
- 数据真实性 ≥ 5 分 ✅

综合 **70 分**：单位经济成立，健康度 B。`,
  },

  investment_analysis: {
    title: '综合投资价值分析报告',
    totalScore: 83,
    conclusion: '跨维度交叉验证一致性高，综合判断偏积极（仅供参考）。核心风险集中在供应链。',
    scores: [
      { dimension: '团队与执行', score: 9 },
      { dimension: '技术先进性', score: 9 },
      { dimension: '市场机会', score: 8 },
      { dimension: '商业模式', score: 8 },
      { dimension: '财务健康', score: 7 },
      { dimension: '法务合规', score: 7 },
    ],
    radar: [r('团队', 90), r('技术', 90), r('市场', 80), r('模式', 80), r('财务', 70), r('法务', 70)],
    markdown: `## 项目摘要
星河机器人在工业人形机器人赛道具备**技术 + 团队双壁垒**，处于 A 轮关键放量期。

## 投资亮点
1. 伺服电机自研 IP，技术护城河强。
2. 团队工程化与量产 know-how 稀缺。
3. 政策与市场双重顺风。

## 综合判断与建议
可行性高、风险中等，**综合判断偏积极（仅供参考，最终由投资人决定）**。主要风险为供应链单点依赖，建议在推进时于条款中设置对赌。`,
  },

  devils: {
    title: '反对派质疑报告',
    conclusion: '识别 3 条主要失败路径，建议补充供应链专项尽调后再决策。',
    markdown: `## 失败优先推演（Failure First）

> "健康的投委会，一定是有冲突的。"

### 三条最可能的失败路径
1. **供应链断裂**：核心减速器单一供应商，一旦断供量产停摆。
2. **量产爬坡失败**：实验室良率 ≠ 产线良率，爬坡可能拖 12 个月。
3. **技术被追平**：大厂以资金+人才在 6-12 个月内逼近。

### 认知偏差提醒
- 谨防"创始人光环效应"放大技术叙事。
- 市场规模测算偏乐观，建议打 7 折复核。

### 结论
不是否决，而是**要求补充供应链专项尽调**与量产里程碑对赌。`,
  },

  ic: {
    title: '投资分析与建议书',
    totalScore: 85,
    conclusion: '四方视角总体偏积极（仅供参考，最终由投资人决定）。下一步：先做供应链专项尽调。',
    scores: [
      { dimension: '技术壁垒', weight: '20%', score: 9 },
      { dimension: '商业模式', weight: '20%', score: 8 },
      { dimension: '团队能力', weight: '20%', score: 9 },
      { dimension: '市场潜力', weight: '15%', score: 8 },
      { dimension: '合规性', weight: '10%', score: 7 },
      { dimension: '风险控制', weight: '10%', score: 7 },
      { dimension: '财务健康度', weight: '5%', score: 7 },
    ],
    radar: [r('技术', 90), r('模式', 80), r('团队', 90), r('市场', 80), r('合规', 70), r('风控', 70)],
    markdown: `## 综合判断
- 核心判断：技术与团队双壁垒扎实，主要不确定性集中在供应链与量产（作为分析参考，非最终裁决）。
- 倾向性参考：**偏积极**（仅供参考，最终由投资人决定）。
- 四方视角小结：激进派[看重放量空间] · 保守派[担忧供应链单点] · 财务派[要求估值锚与回收测算] · 合规派[要求代持整改]

## 综合评分
- **综合评分**：85 分（分析维度，不等同投/不投）

## 主要风险与应对
- 供应链单点依赖：里程碑对赌 + 引入二供。
- 量产爬坡不确定：设置量产良率触发条件。

## 下一步计划
- 关键待验证项：核心减速器二供进展、产线良率、代持结构。
- 建议动作：供应链专项尽调 + 创始人访谈（量产节奏、资金用途）。
- 推进前提：二供落地 + 代持整改先决；若良率持续不达标应转审慎。
- 供参考的投资条件（仅在有意推进时参考）：估值区间待可比交易锚定、份额约 10-12%、供应链里程碑对赌。`,
  },
};
