/**
 * 项目总览通用引擎：Bootstrap 锚点 + 单模块 agent。
 * 单模块流水线：① 抽取+规划 → ② 搜索（注入） → ③ 合成对账（+ 最多 1 跳）。
 * ①③ 用 generateObject 保证 schema；② 确定性、可控成本。
 */
import { generateObject, type LanguageModelV1 } from 'ai';
import type { OverviewAnchors, OverviewModule, OverviewModuleKey, OverviewField, OverviewFieldStatus, OverviewStep } from '@ainvestor/shared';

export type StepFn = (s: OverviewStep) => void;
import { moduleConfig, type FieldDef } from './modules';
import { AnchorsSchema, ExtractSchema, SynthSchema, type ExtractOut } from './schema';

/** 注入给引擎的搜索结果项 */
export interface SearchHit { title: string; url: string; snippet: string; }
/** 注入的搜索函数（由 server 用 Bocha 实现；无 key 时返回 []） */
export type SearchFn = (query: string) => Promise<SearchHit[]>;

const cap = (s: string, n = 30000) => (s.length <= n ? s : s.slice(0, n) + '\n…（已截断）');
const nowISO = () => new Date().toISOString();

/** 重试包装：DeepSeek 偶发 JSON 解析失败（中文里吐 ASCII 引号），重试常能恢复 */
async function withRetry<T>(fn: () => Promise<T>, tries = 2): Promise<T> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try { return await fn(); } catch (e) { last = e; }
  }
  throw last;
}

/** Bootstrap：从 BP 抽搜索锚点 */
export async function runAnchors(model: LanguageModelV1, bpText: string, onStep?: StepFn): Promise<OverviewAnchors> {
  onStep?.({ kind: 'info', text: '建立锚点：识别公司 / 创始人 / 赛道 / 竞品…', at: nowISO() });
  try {
    const { object } = await withRetry(() => generateObject({
      model,
      schema: AnchorsSchema,
      system: '你是投资分析助理。从项目资料中客观抽取用于后续"行业级检索"的锚点，只抽事实。',
      prompt: `从以下资料抽取：公司全称、创始人/核心成员、主要产品、最贴切的"产品品类/赛道细分"（行业检索用，如"安保巡逻机器人""数字版权交易平台"）、所在赛道（较宽）、提到或可推断的竞品。\n\n资料：\n${cap(bpText, 20000)}`,
      temperature: 0.1,
      maxTokens: 500,
    }));
    const a = {
      companyName: object.companyName || '',
      founders: object.founders ?? [],
      products: object.products ?? [],
      category: object.category || '',
      sector: object.sector || '',
      knownCompetitors: object.knownCompetitors ?? [],
    };
    onStep?.({ kind: 'info', text: `锚点：${a.companyName || '（未识别）'} · 品类「${a.category || a.sector || '未识别'}」`, at: nowISO() });
    return a;
  } catch {
    return { companyName: '', founders: [], products: [], category: '', sector: '', knownCompetitors: [] };
  }
}

export interface ModuleAgentOpts {
  moduleKey: OverviewModuleKey;
  bpText: string;
  anchors: OverviewAnchors;
  search: SearchFn;
  model: LanguageModelV1;
  focus?: string;
  maxQueries?: number;     // 每模块基础查询上限
  version?: number;        // 重跑时由编排层传入，最终 version = 该值
  capChars?: number;       // 注入资料的字符上限（由 server 从 config 传入；默认 30K 太小会漏掉靠后的财务表等）
  onStep?: StepFn;         // 实时动作回调（同时写入 trace 持久化）
}

/** 单模块 agent：返回该模块块（含 trace 动作日志；不抛错，失败也返回 error 块以保留 trace） */
export async function runModuleAgent(opts: ModuleAgentOpts): Promise<OverviewModule> {
  const { moduleKey, bpText, anchors, search, model, focus, maxQueries = 3, version = 1, capChars = 30000, onStep } = opts;
  const cfg = moduleConfig(moduleKey);
  const trace: OverviewStep[] = [];
  const step = (kind: OverviewStep['kind'], text: string) => {
    const s: OverviewStep = { kind, text, at: nowISO() };
    trace.push(s);
    onStep?.(s);
  };
  // 带日志的搜索（每条 query：发起 + 命中数；过滤明显垃圾源）
  const searchAll = async (queries: string[]): Promise<SearchHit[]> => {
    const out = await Promise.all(queries.map(async (qq) => {
      step('search', `联网核查：「${qq}」`);
      const h = await search(qq).catch(() => [] as SearchHit[]);
      step('info', `「${qq}」→ 命中 ${h.length} 条`);
      return h;
    }));
    return dedupeHits(out.flat().filter(notJunk));
  };

  try {
    step('info', `${cfg.label} · 提取 BP 字段…`);

    // ① 抽取 + 规划
    // 脆弱点隔离：带 `data` 的图表 JSON（内嵌大量引号）是 DeepSeek 破坏输出 JSON 的主因（竞争 table / 牵引 timeline 最甚）。
    // 三层兜底：先尽力带 data → 失败降级为纯文本抽取（near-bulletproof，暂缺图表）→ 再失败给空 BP 线（模块仍完成，绝不 error）。
    const buildFieldList = (withData: boolean) =>
      cfg.fields
        .map((f) => {
          const dh = withData ? vizDataHint(f.viz) : undefined;
          return `- ${f.id}（${f.label}）${f.hint ? `：${f.hint}` : ''}${f.verifiable ? ' [可外部核实]' : ''}${dh ? ` 〔可选 data 填标准 JSON：${dh}；拿不准就省略 data〕` : ''}`;
        })
        .join('\n');
    const runExtract = (withData: boolean) => generateObject({
      model,
      schema: ExtractSchema,
      system: '你是投资分析助理。从项目**全部上传材料**（BP、财务模型表格、访谈纪要、投资备忘录、MOU 等，不只是 BP）中客观抽取指定模块的字段，只抽事实、不评价。' +
        '**尤其注意：财务/营收/毛利/成本等数据常在 Excel 财务模型里（以表格/CSV 形式出现），务必从中提取，不要因为 BP 未提就写"未披露"。** ' +
        '每个字段尽量写得充分具体（可 1-2 句、含关键数字/名称/背景），不要只写孤词；**确实在所有材料中都未提及**才写"未披露"。若能定位来源，标注来自哪份材料（如〔财务模型〕〔访谈〕〔BP p.N〕）。',
      prompt:
        `# 模块：${cfg.label}\n${cfg.extractHint}\n\n# 需要抽取的字段（用这些 id）\n${buildFieldList(withData)}\n` +
        (focus ? `\n# 本次侧重\n${focus}\n` : '') +
        `\n# 行业级 query 规划：为本模块提出 ${maxQueries} 条以内的检索词，优先"品类/行业/政策/可比公司"等高内容量方向（小公司本身搜不到），人物类需带知名机构强消歧。\n` +
        `\n# 资料（上传材料全文：BP / 财务模型 / 访谈 / 备忘录等，非仅 BP）\n${cap(bpText, capChars)}\n\n# 公司锚点\n公司：${anchors.companyName}｜品类：${anchors.category || anchors.sector}｜创始人：${anchors.founders.join('、')}` +
        `\n\n【硬性约束】各字段 value 文本内部不要使用英文双引号 "（需要时用中文「」）；${withData ? 'data 若填必须是转义正确的合法 JSON，拿不准宁可省略 data。' : '本次不要输出 data 字段，只填 value 文本。'}`,
      temperature: 0.2,
      maxTokens: 1600,
    });
    let ex: ExtractOut;
    try {
      ex = (await withRetry(() => runExtract(true), 2)).object; // 尽力带图表 data
    } catch {
      step('info', '结构化抽取失败，降级为纯文本抽取（字段照出，暂缺图表）');
      try {
        ex = (await withRetry(() => runExtract(false), 2)).object; // 纯文本，极稳
      } catch {
        step('info', 'BP 抽取失败，降级为仅外部线');
        ex = { fields: [], queries: cfg.searchTemplates(anchors) }; // 最终兜底：模块仍完成，不 error
      }
    }
    const bpById = new Map(ex.fields.map((f) => [f.id, f]));

    const fields: Record<string, OverviewField> = {};
    const queries = dedupeQueries([...cfg.searchTemplates(anchors), ...(ex.queries ?? [])], maxQueries);

    // 无可搜（无模板也无规划）→ 仅 BP
    if (!queries.length) {
      step('info', '本模块无需联网，仅取 BP');
      for (const f of cfg.fields) fields[f.id] = withViz(bpToField(bpById.get(f.id)), f, bpById.get(f.id));
      step('done', '完成');
      return done(moduleKey, version, fields, trace);
    }

    // ② 搜索
    let hits = await searchAll(queries);

    // ③ 合成对账 + 行业背景（+ 1 跳）
    step('synth', '交叉对账 + 整理行业背景…');
    const verifiableBp = cfg.fields.filter((f) => f.verifiable).map((f) => ({ id: f.id, value: bpById.get(f.id)?.value ?? '未披露' }));
    let synth = await synthesize(model, cfg.label, verifiableBp, hits);
    if (synth.followups && synth.followups.length) {
      step('info', `追查 ${synth.followups.length} 条线索…`);
      const more = await searchAll(dedupeQueries(synth.followups, 2));
      if (more.length) { hits = dedupeHits([...hits, ...more]); synth = await synthesize(model, cfg.label, verifiableBp, hits); }
    }
    const synthById = new Map(synth.fields.map((f) => [f.id, f]));

    // 组装：非验证字段只走 BP 线；验证字段叠加外部线 + 对账
    const counts = { verify: 0, conflict: 0, gap: 0, bp: 0, ext: 0 };
    for (const f of cfg.fields) {
      const bp = bpById.get(f.id);
      if (!f.verifiable) { const fld = withViz(bpToField(bp), f, bp); counts[fld.status]++; fields[f.id] = fld; continue; }
      const sy = synthById.get(f.id);
      const bpHas = !!bp && !!bp.value && bp.value.trim() !== '' && bp.value.trim() !== '未披露';
      const extVal = cleanExt(sy?.extValue);
      const extHas = extVal !== '';
      const field: OverviewField = { status: 'gap' };
      if (bpHas) field.bp = { value: bp!.value.trim(), page: bp!.page };
      if (extHas) field.ext = { value: extVal }; // 来源走正文 [n] 标记 + 模块 references
      field.status = resolveStatus(true, bpHas, extHas, sy?.status);
      counts[field.status]++;
      if (field.status === 'conflict') step('conflict', `⚡ ${f.label}：${(extVal || '').slice(0, 50)}`);
      fields[f.id] = withViz(field, f, bp);
    }

    // 模块级行业背景
    let background: OverviewModule['background'];
    const bgText = cleanExt(synth.background);
    if (bgText) { background = { text: bgText }; step('info', '已整理外部行业背景'); }

    // 参考来源（编号引用体系）：收集正文 ext/background 里的 [n] → 映射到 hits
    const cited = new Set<number>();
    const collect = (t?: string) => { if (t) for (const m of t.matchAll(/\[(\d+)\]/g)) cited.add(Number(m[1])); };
    for (const f of Object.values(fields)) collect(f.ext?.value);
    collect(background?.text);
    const references = [...cited].sort((a, b) => a - b)
      .map((n) => { const h = hits[n - 1]; return h ? { n, title: h.title, url: h.url, site: hostOf(h.url) } : null; })
      .filter((r): r is { n: number; title: string; url: string; site: string } => !!r);

    step('done', `完成 · ${counts.verify}印证/${counts.conflict}矛盾/${counts.gap}缺口/${counts.bp}仅BP/${counts.ext}外部${background ? ' + 行业背景' : ''}${references.length ? ` · ${references.length}来源` : ''}`);
    return done(moduleKey, version, fields, trace, background, references);
  } catch (err) {
    const msg = (err as Error).message || '未知错误';
    step('error', `失败：${msg.slice(0, 80)}`);
    return { key: moduleKey, status: 'error', version, updatedAt: nowISO(), error: msg, fields: {}, trace };
  }
}

// ---- viz ----
type VizType = NonNullable<OverviewField['viz']>['type'];
const DATA_DRIVEN: VizType[] = ['donut', 'ip', 'finance', 'timeline', 'table', 'members'];

/** 给抽取模型的 data JSON 形状提示 */
function vizDataHint(v?: VizType): string | undefined {
  switch (v) {
    case 'donut': return '[{"label":"名称","v":数字}]（占比或金额）';
    case 'ip': return '{"total":总数,"items":[{"label":"发明专利","v":2},{"label":"软著","v":136}]}';
    case 'finance': return '[{"y":"2025","rev":营收数字,"margin":净利率数字}]';
    case 'timeline': return '[{"y":"2014","t":"事件简述"}]';
    case 'table': return '[["竞品名","一句话定位"]]';
    case 'members': return '[{"name":"姓名","role":"职务/背景"}]';
    default: return undefined; // stepper/tags 由 value 派生
  }
}
function safeJson(s?: string): any {
  if (!s) return undefined;
  try { return JSON.parse(s); } catch { return undefined; }
}
function asItems(arr: any): { label: string; v: number }[] {
  if (!Array.isArray(arr)) return [];
  return arr
    .map((x) => ({ label: String(x.label ?? x.name ?? '').trim(), v: Number(x.v ?? x.value ?? 0) }))
    .filter((i) => i.label && !Number.isNaN(i.v) && i.v > 0);
}
/** 由字段值/ data 构造可视化 payload；无法构造则返回 undefined（前端回退文字） */
function buildViz(def: FieldDef, value: string, data?: string): OverviewField['viz'] {
  if (!def.viz) return undefined;
  if (def.viz === 'stepper') {
    const steps = ['概念', '样机', '上线', '规模化'];
    const cur = steps.findIndex((s) => value.includes(s));
    return { type: 'stepper', steps, cur: cur < 0 ? 0 : cur };
  }
  if (def.viz === 'tags') {
    const items = value.split(/[、,，/\s]+/).map((x) => x.trim()).filter(Boolean).slice(0, 6);
    return items.length ? { type: 'tags', items } : undefined;
  }
  if (!DATA_DRIVEN.includes(def.viz)) return undefined;
  const p = safeJson(data) ?? safeJson(value); // 模型可能把 JSON 塞进 value，兼容
  if (!p) return undefined;
  if (def.viz === 'donut') { const items = asItems(p); return items.length ? { type: 'donut', items } : undefined; }
  if (def.viz === 'ip') {
    const items = asItems(p.items ?? p);
    if (!items.length) return undefined;
    const total = Number(p.total) || items.reduce((a, b) => a + b.v, 0);
    return { type: 'ip', total, items: items.map((i) => ({ ...i, hot: /发明/.test(i.label) })) };
  }
  if (def.viz === 'finance') {
    const years = (Array.isArray(p) ? p : []).map((x) => ({ y: String(x.y ?? x.year ?? ''), rev: Number(x.rev), margin: x.margin != null ? Number(x.margin) : undefined })).filter((x) => x.y && !Number.isNaN(x.rev));
    return years.length ? { type: 'finance', years } : undefined;
  }
  if (def.viz === 'timeline') {
    const events = (Array.isArray(p) ? p : []).map((x) => ({ y: String(x.y ?? x.year ?? ''), t: String(x.t ?? x.event ?? '') })).filter((x) => x.y && x.t);
    return events.length ? { type: 'timeline', events } : undefined;
  }
  if (def.viz === 'table') {
    const rows = (Array.isArray(p) ? p : []).map((r) => (Array.isArray(r) ? r.map(String) : [])).filter((r) => r.length);
    return rows.length ? { type: 'table', cols: ['竞品', '一句话定位'], rows } : undefined;
  }
  if (def.viz === 'members') {
    const list = (Array.isArray(p) ? p : []).map((x) => ({ name: String(x.name ?? ''), role: String(x.role ?? '') })).filter((x) => x.name);
    return list.length ? { type: 'members', list } : undefined;
  }
  return undefined;
}
const isJsonish = (s?: string) => !!s && /^\s*[[{]/.test(s);
/** 由 viz 生成人类可读摘要，替换难看的原始 JSON 文本 */
function vizSummary(v: NonNullable<OverviewField['viz']>): string {
  switch (v.type) {
    case 'members': return v.list.map((m) => m.name).join('、');
    case 'table': return v.rows.map((r) => r[0]).filter(Boolean).join('、');
    case 'donut': return v.items.map((i) => `${i.label} ${i.v}`).join(' / ');
    case 'ip': return `共 ${v.total} 件（发明 ${v.items.find((i) => i.hot)?.v ?? '?'}）`;
    case 'finance': return v.years.map((y) => `${y.y}:${y.rev}`).join(' / ');
    case 'timeline': return v.events.map((e) => `${e.y} ${e.t}`).join('；');
    case 'tags': return v.items.join('、');
    case 'stepper': return v.steps[v.cur] ?? '';
    default: return '';
  }
}
function withViz(field: OverviewField, def: FieldDef, bpRec?: { value: string; data?: string }): OverviewField {
  const vz = buildViz(def, bpRec?.value ?? field.bp?.value ?? '', bpRec?.data);
  if (vz) {
    field.viz = vz;
    const sum = vizSummary(vz);
    if (sum) {
      if (field.bp && isJsonish(field.bp.value)) field.bp.value = sum;
      if (field.ext && isJsonish(field.ext.value)) field.ext.value = sum;
    }
  }
  return field;
}

// ---- helpers ----
/** 清洗外部线：模型对"无结果"常写"未提及/无相关"，统一视为空 */
function cleanExt(v?: string): string {
  const t = (v ?? '').trim();
  if (!t) return '';
  if (/未提及|未提到|无相关|未找到|未发现|没有相关|无搜索结果|未涉及/.test(t) && t.length < 30) return '';
  return t;
}
function bpToField(bp?: { value: string; page?: number }): OverviewField {
  const has = !!bp && !!bp.value && bp.value.trim() !== '' && bp.value.trim() !== '未披露';
  return has ? { bp: { value: bp!.value.trim(), page: bp!.page }, status: 'bp' } : { status: 'gap' };
}
function resolveStatus(
  verifiable: boolean, bpHas: boolean, extHas: boolean, synthStatus?: OverviewFieldStatus,
): OverviewFieldStatus {
  // 以两线"是否真有内容"为准；synth 的 status 仅用于在两线都有时区分 印证/矛盾，
  // 不允许它把"有 BP 但无外部"的字段错误降级为 gap/ext。
  if (!verifiable) return bpHas ? 'bp' : 'gap';
  if (bpHas && extHas) return synthStatus === 'conflict' ? 'conflict' : 'verify';
  if (!bpHas && extHas) return 'ext';
  if (bpHas && !extHas) return 'bp';
  return 'gap';
}
function done(key: OverviewModuleKey, version: number, fields: Record<string, OverviewField>, trace: OverviewStep[], background?: OverviewModule['background'], references?: OverviewModule['references']): OverviewModule {
  return { key, status: 'ready', version, updatedAt: nowISO(), fields, background, references, trace };
}
function hostOf(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}
const JUNK_TITLE = ['工图网', '工作日:09:00', '收藏工图'];
function notJunk(h: SearchHit): boolean {
  return !JUNK_TITLE.some((j) => h.title.includes(j));
}
function dedupeQueries(qs: string[], cap: number): string[] {
  const seen = new Set<string>(); const out: string[] = [];
  for (const q of qs) { const t = (q || '').trim(); if (t && !seen.has(t)) { seen.add(t); out.push(t); } if (out.length >= cap) break; }
  return out;
}
function dedupeHits(hits: SearchHit[]): SearchHit[] {
  const seen = new Set<string>(); const out: SearchHit[] = [];
  for (const h of hits) { if (h.url && !seen.has(h.url)) { seen.add(h.url); out.push(h); } }
  return out.slice(0, 12);
}
/** 合成对账；失败（含 JSON 解析失败）重试，最终仍失败则降级返回空（模块退回 BP-only，不崩） */
async function synthesize(
  model: LanguageModelV1, label: string,
  bpFields: { id: string; value: string }[], hits: SearchHit[],
): Promise<{ fields: { id: string; extValue: string; url?: string; status: OverviewFieldStatus }[]; background?: string; backgroundUrls?: string[]; followups?: string[] }> {
  const hitList = hits.length
    ? hits.map((h, i) => `[${i + 1}] ${h.title}\n    URL: ${h.url}\n    ${h.snippet}`).join('\n')
    : '（无搜索结果）';
  const bpList = bpFields.length ? bpFields.map((f) => `- ${f.id}: ${f.value}`).join('\n') : '（本模块无可外部核实字段，仅需整理行业背景）';
  try {
    const { object } = await withRetry(() => generateObject({
      model,
      schema: SynthSchema,
      system:
        '你在为投资人整理"外部资讯"：① 对可核实字段做交叉验证；② 整理一段模块级"外部行业背景"。' +
        '【充分利用】只要搜索结果含相关的行业/品类/市场/政策/可比公司/融资等信息，就尽量写进外部线或 background，宁可多写有用的行业信息，也不要轻易留空；外部线尽量 1-2 句、具体带数字。' +
        '【必须过滤】明显是其它公司、错品类、或与本项目无关的结果一律忽略，不要写进来。' +
        '【引用格式·重要】凡引用某条结果，必须在该句末尾用方括号编号标注，如 [1] 或连用 [3][5]；编号就是下方结果前的序号；不要写"来源1""(来源[1])"等其它写法，只用 [n]。' +
        '【硬性约束1】只能引用下方真实存在的结果编号，禁止编造编号或链接。url 字段可不填（引用走 [n]）。' +
        '【硬性约束2】字符串内部不要用英文双引号"，引用用中文「」或《》。' +
        '状态：verify(外部印证BP) / conflict(外部与BP矛盾) / gap(两边都无) / bp(只有BP、外部查不到) / ext(BP没说、外部补充)。',
      prompt: `# 模块：${label}\n\n# BP 线结论\n${bpList}\n\n# 外部搜索结果（只能引用这里的 URL）\n${hitList}`,
      temperature: 0.2,
      maxTokens: 1800,
    }));
    return object;
  } catch (err) {
    console.warn(`[overview] synth 降级(${label}):`, (err as Error).message);
    return { fields: [] };
  }
}
