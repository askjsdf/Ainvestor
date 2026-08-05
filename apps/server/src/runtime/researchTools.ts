/**
 * Deep research 工具层（server 侧实例化，绑定 projectId + RefCollector）。
 * 三类：外部搜索 / 内部资料(可扩展) / 上游报告。未来案例库等内部源在此 registry 追加即可。
 */
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { AGENTS, type AgentId, type OverviewModuleKey } from '@ainvestor/shared';
import { RefCollector, type ResearchTool } from '@ainvestor/agents';
import { db, schema } from '../db';
import { loadProjectRow, loadSourcesStructured } from './context';
import { bochaSearch } from './search';
import { wechatSearch } from './searchWechat';

const MODULE_LABELS: Record<string, string> = {
  positioning: '定位', team: '团队', product: '产品', market: '市场', competition: '竞争',
  businessModel: '商业模式', traction: '牵引', financials: '财务', funding: '融资', risk: '风险',
};
const MODULE_KEYS = Object.keys(MODULE_LABELS) as OverviewModuleKey[];

/** 把一段含 [oldN] 的文本，按 module.references 重映射到全局 RefCollector 的新编号 */
function remapCitations(text: string, refs: { n: number; title: string; url: string; site?: string }[] | undefined, refSink: RefCollector): string {
  if (!text || !refs?.length) return text || '';
  const map = new Map<number, number>();
  for (const r of refs) map.set(r.n, refSink.cite({ title: r.title, url: r.url, site: r.site }));
  return text.replace(/\[(\d+)\]/g, (m, d) => {
    const nn = map.get(Number(d));
    return nn ? `[${nn}]` : m;
  });
}

/** web 搜索（博查）：每条命中登记进引用收集器，返回带 [n] 的文本 */
function webSearchTool(refs: RefCollector): ResearchTool {
  return {
    name: 'web_search',
    description: '搜索互联网获取外部信息（市场规模、政策、竞品、融资、行业数据、失败案例等）。返回带来源编号 [n] 的结果，可在结论中引用。',
    parameters: z.object({ query: z.string().describe('搜索关键词；优先搜行业/品类/政策等传播度高的词，而非小公司名') }),
    execute: async (args) => {
      const query = String(args.query ?? '').trim();
      if (!query) return '（空查询）';
      const hits = await bochaSearch(query, 6);
      if (!hits.length) return `（"${query}" 无搜索结果）`;
      return hits
        .map((h) => {
          const n = refs.cite({ title: h.title, url: h.url, site: hostOf(h.url) });
          const body = (h.snippet || '').replace(/\s+/g, ' ').slice(0, 240);
          return `[${n}] ${h.title}：${body}`;
        })
        .join('\n');
    },
  };
}

/** 微信搜一搜（wxrank）：与博查平行的第二来源。命中登记进引用，site 用公众号名。 */
function wechatSearchTool(refs: RefCollector): ResearchTool {
  return {
    name: 'wechat_search',
    description: '搜索微信公众号文章（搜一搜）：中文自媒体/一级市场视角——融资动态、创始人背景、行业热点、政策解读、竞品与舆情。'
      + '【硬性要求】只搜**单个精确实体**：一个公司名 / 一个人名 / 一个品类词，最多再带一个限定词。**禁止拼接多个词**。'
      + '反例：「孙傲然 创造进化 北京 科技 AI投研」；正例：「孙傲然」或「创造进化」或「AI投研 融资」。返回带来源编号 [n]，可在结论中引用。',
    parameters: z.object({ keyword: z.string().describe('单个精确实体：公司名 / 人名 / 品类（最多 2 个词）。禁止拼接多词长句，如「人名 公司 城市 赛道」') }),
    execute: async (args) => {
      let keyword = String(args.keyword ?? '').trim();
      if (!keyword) return '（空关键词）';
      // 兜底：AI 若仍拼了长句（>3 词），只保留前 2 个词，逼近「单精确实体」
      const parts = keyword.split(/\s+/).filter(Boolean);
      if (parts.length > 3) keyword = parts.slice(0, 2).join(' ');
      const hits = await wechatSearch(keyword, 6, 4); // 最热优先，行业/舆情内容量大
      if (!hits.length) return `（"${keyword}" 无微信结果）`;
      return hits
        .map((h) => {
          const n = refs.cite({ title: h.title, url: h.url, site: h.account || '微信公众号' });
          const meta = [h.account, h.pubTime].filter(Boolean).join(' · ');
          const body = (h.snippet || '').slice(0, 240);
          return `[${n}] ${h.title}${meta ? `（${meta}）` : ''}${body ? '：' + body : ''}`;
        })
        .join('\n');
    },
  };
}

/** 读背景调查总览的某个模块（内部事实层，免费且已带引用） */
function readOverviewModuleTool(projectId: string, refs: RefCollector): ResearchTool {
  return {
    name: 'read_overview_module',
    description: `读取项目「背景调查总览」的某个模块（内部已查证事实，优先使用）。模块：${MODULE_KEYS.map((k) => `${k}(${MODULE_LABELS[k]})`).join('、')}。`,
    parameters: z.object({ moduleKey: z.enum(MODULE_KEYS as [string, ...string[]]).describe('要读取的总览模块 key') }),
    execute: async (args) => {
      const key = String(args.moduleKey ?? '');
      const proj = await loadProjectRow(projectId);
      const mod = proj?.overview?.modules?.[key as OverviewModuleKey];
      if (!mod) return `（总览模块「${MODULE_LABELS[key] ?? key}」暂无数据）`;
      const lines: string[] = [`# 总览·${MODULE_LABELS[key] ?? key}`];
      for (const [fid, f] of Object.entries(mod.fields ?? {})) {
        const bp = f.bp?.value ? `BP：${f.bp.value}` : '';
        const ext = f.ext?.value ? `外部：${f.ext.value}` : '';
        const v = [bp, ext].filter(Boolean).join(' | ');
        if (v) lines.push(`- ${fid}（${f.status}）：${v}`);
      }
      if (mod.background?.text) lines.push(`\n外部行业背景：${mod.background.text}`);
      return remapCitations(lines.join('\n'), mod.references, refs);
    },
  };
}

/** 在一段（可能含「# 第 N 页」标记的）全文中，定位某 index 处所属页码 */
function pageAt(full: string, idx: number): number | null {
  const before = full.slice(0, idx);
  let m: RegExpExecArray | null;
  let last: number | null = null;
  const re = /#\s*第\s*(\d+)\s*页/g;
  while ((m = re.exec(before))) last = Number(m[1]);
  return last;
}

/** 关键词检索全部上传材料原文（内部；逐文件检索，返回带「来源文件标签 + 文件内页码」的段落） */
function searchSourcesTool(projectId: string): ResearchTool {
  return {
    name: 'search_sources',
    description:
      '在本项目全部上传材料（BP、财务模型、访谈、备忘录、MOU 等）全文中按关键词检索相关段落。' +
      '每条结果前带其来源文件标签〔文件名 p.N〕，引用时**原样照抄该标签**（不要一律写成 BP）。',
    parameters: z.object({ query: z.string().describe('检索关键词，可空格分隔多个') }),
    execute: async (args) => {
      const terms = String(args.query ?? '').split(/\s+/).filter(Boolean);
      // 直查资料全文（不受注入预算截断）→ 大文件/被截断的财务明细也能按需捞回（P2）。逐文件检索以保留来源身份。
      const srcs = await loadSourcesStructured(projectId);
      if (!srcs.length) return '（项目暂无已解析资料）';
      const hits: string[] = [];
      for (const s of srcs) {
        const paras = s.text.split(/\n{2,}/).map((p) => p.trim()).filter((p) => p && !/^#\s*第\s*\d+\s*页$/.test(p));
        const pick = terms.length ? paras.filter((p) => terms.some((t) => p.includes(t))) : paras.slice(0, 2);
        for (const p of pick) {
          const pg = pageAt(s.text, s.text.indexOf(p)); // 页码按**该文件内部**计，不跨文件混号
          hits.push(`${pg ? `〔${s.label} p.${pg}〕` : `〔${s.label}〕`} ${p.slice(0, 400)}`);
          if (hits.length >= 6) break;
        }
        if (hits.length >= 6) break;
      }
      if (!hits.length) return `（上传材料中未找到含「${terms.join(' / ')}」的段落）`;
      return hits.join('\n---\n');
    },
  };
}

/** 读某位上游专家已产出的报告（供综合/质疑/投委会交叉印证） */
function readUpstreamReportTool(projectId: string): ResearchTool {
  return {
    name: 'read_upstream_report',
    description: '读取某位上游专家已产出的最新报告全文，用于交叉印证。专家：' +
      (Object.keys(AGENTS) as AgentId[]).filter((a) => a !== 'meeting_manager').map((a) => `${a}(${AGENTS[a].nickname})`).join('、'),
    parameters: z.object({ agentId: z.string().describe('上游专家 id') }),
    execute: async (args) => {
      const agentId = String(args.agentId ?? '');
      const rows = await db
        .select()
        .from(schema.reports)
        .where(and(eq(schema.reports.projectId, projectId), eq(schema.reports.agentId, agentId as AgentId), eq(schema.reports.isLatest, true), eq(schema.reports.status, 'ready')))
        .limit(1);
      const r = rows[0];
      if (!r) return `（${AGENTS[agentId as AgentId]?.nickname ?? agentId} 暂无已完成报告）`;
      return `# ${AGENTS[agentId as AgentId]?.nickname ?? agentId}《${r.title}》\n${(r.markdown ?? '').slice(0, 4000)}`;
    },
  };
}

function hostOf(url: string): string | undefined {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return undefined; }
}

// ─── 扩展点：内部资料工具 registry ─────────────────────────────────────────────
// 新增内部数据源（如投资机构自有案例库、portfolio、历史尽调库）只需：
//   1) 写一个返回 ResearchTool 的工厂（参数注入 projectId / orgId / refs）；
//   2) 把它加进下方 buildResearchTools 的数组即可——引擎与角色配置无需改动。
// 约定：execute 返回喂给模型的纯文本；外部来源用 refs.cite() 登记并在文本里嵌 [n]；
//       内部来源（不可公开链接）不计引用编号，直接给文本。execute 不应抛错（自行兜底）。
//
// 示例 stub（未接入；接入后从环境/配置读取数据源，并加入 buildResearchTools）：
export function caseLibraryTool(_orgId: string): ResearchTool {
  return {
    name: 'read_case_library',
    description: '检索本机构历史投资案例库（同类项目的尽调结论、踩坑、退出表现），用于横向对标。',
    parameters: z.object({ query: z.string().describe('检索关键词：行业/赛道/商业模式等') }),
    execute: async () => '（案例库尚未接入：请在 researchTools.ts 接入机构案例库数据源后启用）',
  };
}

/** 构建一次 deep research 运行的工具集（共享同一 RefCollector） */
export function buildResearchTools(projectId: string, refs: RefCollector): ResearchTool[] {
  return [
    readOverviewModuleTool(projectId, refs),
    searchSourcesTool(projectId),
    readUpstreamReportTool(projectId),
    webSearchTool(refs),
    wechatSearchTool(refs),
    // 未来内部源在此追加，例如：caseLibraryTool(orgId),
  ];
}
