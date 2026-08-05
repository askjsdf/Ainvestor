/**
 * 统一导出服务：Document(report/memo/deck) → Word / PDF / PPT。
 * markdown 走 AST（marked）解析为结构化块，三格式一致渲染；雷达图服务端渲成 PNG 嵌入。
 */
import { marked, type Tokens } from 'marked';
import {
  Document as DocxDocument, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, ImageRun,
  Header, Footer, PageNumber, BorderStyle, ShadingType, AlignmentType, VerticalAlign, ExternalHyperlink,
  HorizontalPositionRelativeFrom, VerticalPositionRelativeFrom, TabStopType,
} from 'docx';
import PptxGenJS from 'pptxgenjs';
import PDFDocument from 'pdfkit';

import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import type { Document, RadarPoint, ProjectOverview, OverviewModuleKey } from '@ainvestor/shared';

// pptxgenjs 在 tsx/ESM 下默认导出可能是 namespace，取真正的构造函数
const PptxCtor = (PptxGenJS as unknown as { default?: typeof PptxGenJS }).default ?? PptxGenJS;

export type ExportFormat = 'word' | 'pdf' | 'ppt';

// ─── 中文字体（雷达图 canvas + pdfkit 共用，否则中文方框/乱码）────────────────
const CJK_FONT_NAME = 'AInvestorCJK';
const CJK_FONT_PATH: string | null = (() => {
  const bundled = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../assets/fonts/NotoSansSC-Regular.otf');
  const candidates = [process.env.CJK_FONT_PATH, bundled, '/System/Library/Fonts/Supplemental/Songti.ttc'].filter(Boolean) as string[];
  return candidates.find((p) => existsSync(p)) ?? null;
})();
let cjkReady = false;
if (CJK_FONT_PATH) {
  try {
    GlobalFonts.registerFromPath(CJK_FONT_PATH, CJK_FONT_NAME);
    cjkReady = true;
  } catch {
    /* fall back to default */
  }
}
const cjkFont = (px: number) => `${px}px "${cjkReady ? CJK_FONT_NAME : 'sans-serif'}", sans-serif`;

// ─── 品牌资产 & 配色（来自 AInvestor 输出模版：黑金 + 米白）────────────────────
const ASSET = (rel: string) => {
  const p = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../assets/brand/', rel);
  return existsSync(p) ? p : null;
};
const BRAND = {
  ink: '#1F1F1F', sub: '#4a4a4a', faint: '#9a9a9a', gold: '#B08A3E', goldSoft: '#C7A85E',
  cream: '#F7F3EA', line: '#E4DFD2', good: '#0a7c42', warn: '#b25e09', bad: '#c0392b',
  coverBg: ASSET('cover-bg.png'), logo: ASSET('logo.png'),
};

// ─── 清洗：去掉图表 JSON 代码块 / 残留 [SCORES] ──────────────────────────────
export function cleanMarkdown(md: string): string {
  return (md || '')
    .replace(/```json[\s\S]*?```\s*/g, '')
    .replace(/```[\s\S]*?"type":\s*["']chart["'][\s\S]*?```\s*/g, '')
    .replace(/\[SCORES\][\s\S]*?\[\/SCORES\]/g, '')
    .replace(/〔\s*((?:\[\d+\])+)\s*〕/g, '$1') // 修畸形引用 〔[4][6]〕 → [4][6]
    .trim();
}

const stripInline = (t: string) =>
  t.replace(/\*\*(.+?)\*\*/g, '$1').replace(/\*(.+?)\*/g, '$1').replace(/`(.+?)`/g, '$1').replace(/\[(.+?)\]\([^)]*\)/g, '$1');

// 把模型抽取里残留的 JSON 值（如 {"data":[{"name":"谢峰","role":"创始人"}]}）转成可读中文，避免表格里出现裸 JSON
function humanizeJson(raw?: string): string {
  const t = (raw ?? '').trim();
  if (!t || !/^[[{]/.test(t)) return t; // 非 JSON 直接返回
  let v: unknown;
  try { v = JSON.parse(t); } catch { return t; }
  const NAME_KEYS = ['name', 'title', '名称', '公司', '公司名称', 'company', 'key'];
  const fmtItem = (item: unknown): string => {
    if (item == null) return '';
    if (typeof item !== 'object') return String(item);
    const obj = item as Record<string, unknown>;
    const keys = Object.keys(obj);
    const nameKey = NAME_KEYS.find((k) => k in obj);
    if (nameKey) {
      const rest = keys.filter((k) => k !== nameKey).map((k) => obj[k]).filter((x) => x != null && x !== '').join('，');
      return rest ? `${obj[nameKey]}（${rest}）` : String(obj[nameKey]);
    }
    return keys.map((k) => `${k}:${obj[k]}`).join('，');
  };
  const WRAP_KEYS = ['data', 'value', 'result', 'items', 'list']; // 单层包装键，直接展开（如 {data:"7人"} → 7人）
  const fmt = (val: unknown): string => {
    if (Array.isArray(val)) return val.map(fmtItem).filter(Boolean).join('；');
    if (val && typeof val === 'object') {
      const o = val as Record<string, unknown>;
      const keys = Object.keys(o);
      const wrap = WRAP_KEYS.find((k) => k in o);
      if (wrap && keys.length === 1) return fmt(o[wrap]);
      const arrKey = keys.find((k) => Array.isArray(o[k])); // 展开内部数组，如 {data:[...]}
      if (arrKey) return fmt(o[arrKey]);
      return keys.map((k) => `${k}：${fmtItem(o[k])}`).join('；');
    }
    return String(val);
  };
  const out = fmt(v).trim();
  return out || t;
}

// 引用标记：〔…〕 / 【…】 / [n] / [n][m] → 正文中弱化为金色小字，不打断阅读流畅性
const CITE_RE = /(〔[^〕]*〕|【[^】]*】|\[\d+\](?:\s*\[\d+\])*)/g;
const isCite = (s: string) => /^(〔|【|\[\d)/.test(s);

// ─── markdown → 结构化块 ────────────────────────────────────────────────────
type Block =
  | { type: 'heading'; depth: number; text: string }
  | { type: 'para'; text: string }
  | { type: 'quote'; text: string }
  | { type: 'list'; ordered: boolean; items: string[] }
  | { type: 'table'; header: string[]; rows: string[][] }
  | { type: 'code'; text: string };

const CIRCLED = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳';
/**
 * 把「行内罗列挤成一段」的密集段落拆成 引导语 + 清单项，提升可读性（C 杠杆，全报告受益）。
 * 只在明显是有序罗列时触发：圈码 ①②③（≥2 个），或 1) 2) 3) 从 1 起严格递增（≥2 个），否则返回 null。
 */
function splitEnum(text: string): { intro: string; items: string[] } | null {
  const t = text.trim();
  const sliceAt = (idxs: number[]): { intro: string; items: string[] } => {
    const items: string[] = [];
    for (let i = 0; i < idxs.length; i++) {
      const seg = t.slice(idxs[i], i + 1 < idxs.length ? idxs[i + 1] : t.length).trim();
      // 去掉开头的序号标记（清单自带项目符号）与结尾的分隔符
      items.push(seg.replace(/^([①-⑳]|(?:[1-9]|1[0-5])[)）])\s*/, '').replace(/[，、；;]\s*$/, '').trim());
    }
    return { intro: t.slice(0, idxs[0]).trim(), items: items.filter(Boolean) };
  };
  // A. 圈码 ①②③…（本身有序）
  const circ = [...t.matchAll(new RegExp(`[${CIRCLED}]`, 'g'))].map((m) => m.index!);
  if (circ.length >= 2) return sliceAt(circ);
  // B. 1) 2) 3)…（要求从 1 起严格递增，且标记前是句首/空白/标点，避免误伤 $3B) / p.6-7) 等）
  const cand: { i: number; n: number }[] = [];
  const re = /([1-9]|1[0-5])[)）]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(t))) {
    const before = m.index === 0 ? '' : t[m.index - 1];
    if (m.index === 0 || /[\s，。；：、（(]/.test(before)) cand.push({ i: m.index, n: Number(m[1]) });
  }
  const seq: number[] = [];
  let expect = 1;
  for (const c of cand) if (c.n === expect) { seq.push(c.i); expect++; }
  if (seq.length >= 2) return sliceAt(seq);
  return null;
}

function parseBlocks(md: string): Block[] {
  const blocks: Block[] = [];
  for (const tok of marked.lexer(cleanMarkdown(md))) {
    switch (tok.type) {
      case 'heading': {
        const t = tok as Tokens.Heading;
        blocks.push({ type: 'heading', depth: t.depth, text: t.text });
        break;
      }
      case 'paragraph': {
        const txt = (tok as Tokens.Paragraph).text;
        const en = splitEnum(txt); // 密集行内罗列 → 引导语 + 清单（C 杠杆）
        if (en && en.items.length >= 2) {
          if (en.intro) blocks.push({ type: 'para', text: en.intro });
          blocks.push({ type: 'list', ordered: false, items: en.items });
        } else {
          blocks.push({ type: 'para', text: txt });
        }
        break;
      }
      case 'blockquote': {
        blocks.push({ type: 'quote', text: (tok as Tokens.Blockquote).text });
        break;
      }
      case 'list': {
        const t = tok as Tokens.List;
        blocks.push({ type: 'list', ordered: !!t.ordered, items: t.items.map((i) => i.text) });
        break;
      }
      case 'table': {
        const t = tok as Tokens.Table;
        blocks.push({ type: 'table', header: t.header.map((c) => c.text), rows: t.rows.map((r) => r.map((c) => c.text)) });
        break;
      }
      case 'code': {
        blocks.push({ type: 'code', text: (tok as Tokens.Code).text });
        break;
      }
      default:
        break;
    }
  }
  return blocks;
}

// ─── 雷达图 → PNG ───────────────────────────────────────────────────────────
export function renderRadarPng(radar: RadarPoint[], color = '#2563eb'): Buffer {
  const size = 440;
  const cx = size / 2;
  const cy = size / 2;
  const R = size * 0.32;
  const n = radar.length;
  const cv = createCanvas(size, size);
  const g = cv.getContext('2d');
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, size, size);
  if (n >= 3) {
    // 网格环
    for (let ring = 1; ring <= 4; ring++) {
      g.beginPath();
      for (let i = 0; i <= n; i++) {
        const a = -Math.PI / 2 + (i % n) * 2 * Math.PI / n;
        const r = (R * ring) / 4;
        const x = cx + r * Math.cos(a);
        const y = cy + r * Math.sin(a);
        i ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.strokeStyle = '#e5e7eb';
      g.stroke();
    }
    // 轴 + 标签
    g.fillStyle = '#374151';
    g.font = cjkFont(14);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + i * 2 * Math.PI / n;
      g.beginPath();
      g.moveTo(cx, cy);
      g.lineTo(cx + R * Math.cos(a), cy + R * Math.sin(a));
      g.strokeStyle = '#e5e7eb';
      g.stroke();
      g.fillText(radar[i].subject, cx + (R + 22) * Math.cos(a), cy + (R + 22) * Math.sin(a));
    }
    // 数据多边形
    g.beginPath();
    for (let i = 0; i <= n; i++) {
      const idx = i % n;
      const a = -Math.PI / 2 + idx * 2 * Math.PI / n;
      const v = Math.max(0, Math.min(100, radar[idx].score || 0)) / 100;
      const x = cx + R * v * Math.cos(a);
      const y = cy + R * v * Math.sin(a);
      i ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.closePath();
    g.fillStyle = color + '44';
    g.fill();
    g.strokeStyle = color;
    g.lineWidth = 2;
    g.stroke();
  }
  return cv.toBuffer('image/png');
}

// ─── Word（品牌化：封面 + 页眉页脚页码 + 摘要框 + 真表格 + 引用弱化，与 PDF 规格对齐）──
const WD = {
  ink: '1F1F1F', sub: '4A4A4A', faint: '9A9A9A', gold: 'B08A3E', goldSoft: 'C7A85E',
  cream: 'F7F3EA', line: 'E4DFD2', zebra: 'FBF9F3', white: 'FFFFFF',
  good: '0A7C42', warn: 'B25E09', bad: 'C0392B',
};
const scoreColorW = (s: number) => (s >= 75 ? WD.good : s >= 55 ? WD.warn : WD.bad);
const CONTENT_W = 10080; // 内容宽（twips）= 页宽 12240 − 左右各 1080

// 读品牌图 + 尺寸（PNG 宽高在 IHDR，偏移 16/20）
const brandImg = (rel: string): { buf: Buffer; w: number; h: number } | null => {
  const p = ASSET(rel);
  if (!p) return null;
  try { const buf = readFileSync(p); return { buf, w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) }; } catch { return null; }
};

// 背景调查对账状态标签 ⟦印证⟧ 等，导出按语义上色（绿/红/灰）
const STATUS_RE = /(⟦[^⟧]+⟧)/g;
const STATUS_COLOR_DOCX: Record<string, string> = { 印证: WD.good, 矛盾: WD.bad, 缺口: WD.faint, '仅BP': WD.sub, 外部补充: WD.warn };

// 富文本：**加粗** 生效，引用标记（〔…〕/【…】/[n]）弱化为金色小字，⟦状态⟧ 语义上色
function wRuns(text: string, size = 21, color = WD.ink): TextRun[] {
  const out: TextRun[] = [];
  for (const chunk of String(text).split(STATUS_RE).filter((s) => s != null && s !== '')) {
    const sw = chunk.match(/^⟦([^⟧]+)⟧$/);
    if (sw) { out.push(new TextRun({ text: sw[1], bold: true, size: size - 3, color: STATUS_COLOR_DOCX[sw[1]] ?? WD.sub })); continue; }
    for (const seg of chunk.split(CITE_RE).filter((s) => s != null && s !== '')) {
      if (isCite(seg)) { out.push(new TextRun({ text: stripInline(seg), color: WD.goldSoft, size: size - 4 })); continue; }
      for (const p of seg.split(/(\*\*[^*]+\*\*)/g).filter(Boolean)) {
        out.push(p.startsWith('**') && p.endsWith('**')
          ? new TextRun({ text: stripInline(p.slice(2, -2)), bold: true, size, color })
          : new TextRun({ text: stripInline(p), size, color }));
      }
    }
  }
  return out.length ? out : [new TextRun({ text: '', size, color })];
}

const wCell = (s: string) => humanizeJson(s || '').replace(/\s+/g, ' ').trim();

// 真表格：金底表头（白粗字）+ 斑马纹 + 细边框；weights 控制列宽比例
function wTable(header: string[], rows: string[][], weights?: number[]): Table {
  const cols = header.length || 1;
  const wt = weights && weights.length === cols ? weights : header.map(() => 1);
  const wsum = wt.reduce((a, b) => a + b, 0);
  const colW = wt.map((x) => Math.round((CONTENT_W * x) / wsum));
  const bd = { style: BorderStyle.SINGLE, size: 2, color: WD.line };
  const margins = { top: 60, bottom: 60, left: 100, right: 100 };
  const headRow = new TableRow({
    tableHeader: true,
    children: header.map((h, i) => new TableCell({
      width: { size: colW[i], type: WidthType.DXA }, shading: { type: ShadingType.CLEAR, fill: WD.gold, color: 'auto' }, margins,
      children: [new Paragraph({ children: [new TextRun({ text: stripInline(h), bold: true, color: WD.white, size: 19 })] })],
    })),
  });
  const bodyRows = rows.map((r, ri) => new TableRow({
    children: r.map((c, ci) => new TableCell({
      width: { size: colW[ci], type: WidthType.DXA },
      shading: ri % 2 === 1 ? { type: ShadingType.CLEAR, fill: WD.zebra, color: 'auto' } : undefined,
      margins,
      children: [new Paragraph({ alignment: header[ci] === '评分' ? AlignmentType.RIGHT : AlignmentType.LEFT, children: [new TextRun({ text: wCell(c), size: 18, color: WD.ink })] })],
    })),
  }));
  return new Table({ width: { size: CONTENT_W, type: WidthType.DXA }, columnWidths: colW, borders: { top: bd, bottom: bd, left: bd, right: bd, insideHorizontal: bd, insideVertical: bd }, rows: [headRow, ...bodyRows] });
}

// 小节标题：金色左侧强调条 + 加粗
function wHeading(text: string, size: number): Paragraph {
  return new Paragraph({
    spacing: { before: 220, after: 100 },
    border: { left: { style: BorderStyle.SINGLE, size: 20, color: WD.gold, space: 10 } },
    indent: { left: 130 },
    children: [new TextRun({ text: stripInline(text), bold: true, size, color: WD.ink })],
  });
}

// 摘要框：评分徽标 + 结论（米色底、无边框单行表）
function wSummary(d: Document): Table {
  const noBd = { style: BorderStyle.NONE, size: 0, color: 'auto' };
  const shade = { type: ShadingType.CLEAR, fill: WD.cream, color: 'auto' };
  const cells: TableCell[] = [];
  if (d.totalScore != null) {
    cells.push(new TableCell({
      width: { size: 1700, type: WidthType.DXA }, shading: shade, verticalAlign: VerticalAlign.CENTER, margins: { top: 140, bottom: 140, left: 120, right: 60 },
      children: [
        new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: String(d.totalScore), bold: true, size: 52, color: scoreColorW(d.totalScore) })] }),
        new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: '综合评分', size: 16, color: WD.faint })] }),
      ],
    }));
  }
  cells.push(new TableCell({
    width: { size: d.totalScore != null ? CONTENT_W - 1700 : CONTENT_W, type: WidthType.DXA }, shading: shade, verticalAlign: VerticalAlign.CENTER, margins: { top: 140, bottom: 140, left: 180, right: 180 },
    children: [new Paragraph({ children: [new TextRun({ text: stripInline(d.conclusion || ''), size: 21, color: WD.sub })] })],
  }));
  return new Table({ width: { size: CONTENT_W, type: WidthType.DXA }, borders: { top: noBd, bottom: noBd, left: noBd, right: noBd, insideHorizontal: noBd, insideVertical: noBd }, rows: [new TableRow({ children: cells })] });
}

// markdown 块 → docx（品牌样式）
function blocksToDocx(md: string): (Paragraph | Table)[] {
  const out: (Paragraph | Table)[] = [];
  for (const b of parseBlocks(md)) {
    if (b.type === 'heading') {
      out.push(b.depth === 1
        ? wHeading(b.text, 29)
        : new Paragraph({ spacing: { before: 160, after: 60 }, children: [new TextRun({ text: stripInline(b.text), bold: true, size: 24, color: WD.ink })] }));
    } else if (b.type === 'para') {
      // A：加大段间距(130→190)与行距(300→330)，给正文呼吸感
      out.push(new Paragraph({ spacing: { after: 190, line: 330 }, alignment: AlignmentType.JUSTIFIED, children: wRuns(b.text) }));
    } else if (b.type === 'quote') {
      // 次级内容（如背景调查的「外部核验」）：左缩进 + 浅色 + 金色左边条，弱化为辅助视角
      out.push(new Paragraph({
        spacing: { after: 190, line: 330 },
        indent: { left: 300 },
        border: { left: { style: BorderStyle.SINGLE, size: 14, color: WD.goldSoft, space: 10 } },
        children: wRuns(b.text, 21, WD.sub),
      }));
    } else if (b.type === 'list') {
      b.items.forEach((it) => out.push(new Paragraph({ spacing: { after: 90, line: 320 }, indent: { left: 300, hanging: 210 }, children: [new TextRun({ text: '•  ', color: WD.gold, size: 21 }), ...wRuns(it)] })));
    } else if (b.type === 'code') {
      out.push(new Paragraph({ children: [new TextRun({ text: b.text, font: 'Courier New', size: 18, color: WD.sub })] }));
    } else if (b.type === 'table') {
      out.push(wTable(b.header, b.rows));
      out.push(new Paragraph({ spacing: { after: 140 }, children: [] }));
    }
  }
  return out;
}

async function renderWord(docs: Document[], projectName: string): Promise<Buffer> {
  const logo = brandImg('logo.png');
  const coverBg = brandImg('cover-bg.png');
  const dateStr = new Date().toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' });
  const scope = docs.length === 1 ? docs[0].title : `含 ${docs.length} 份分析`;

  // ── 封面 section（无页眉页脚；整幅底图铺满 + 居中 logo/标题）──
  const cover: Paragraph[] = [];
  const spacer = (n = 1) => { for (let i = 0; i < n; i++) cover.push(new Paragraph({ children: [] })); };
  if (coverBg) {
    cover.push(new Paragraph({ children: [new ImageRun({
      data: coverBg.buf, type: 'png', transformation: { width: 816, height: 1056 },
      floating: {
        horizontalPosition: { relative: HorizontalPositionRelativeFrom.PAGE, offset: 0 },
        verticalPosition: { relative: VerticalPositionRelativeFrom.PAGE, offset: 0 },
        behindDocument: true, allowOverlap: true,
      },
    })] }));
  }
  spacer(6);
  if (logo) cover.push(new Paragraph({ alignment: AlignmentType.CENTER, children: [new ImageRun({ data: logo.buf, type: 'png', transformation: { width: 190, height: Math.round((190 * logo.h) / logo.w) } })] }));
  spacer(3);
  cover.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 120 }, children: [new TextRun({ text: projectName, bold: true, size: 60, color: WD.ink })] }));
  cover.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 80 }, children: [new TextRun({ text: '投资分析报告', size: 40, color: WD.ink })] }));
  cover.push(new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: scope, size: 24, color: WD.sub })] }));
  spacer(7);
  cover.push(new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: '撰写方：AInvestor', size: 22, color: WD.sub })] }));
  cover.push(new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: dateStr, size: 22, color: WD.sub })] }));
  spacer(1);
  cover.push(new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: '机密 · 仅供内部投资决策使用', size: 17, color: WD.faint })] }));

  // ── 内容 section ──
  const body: (Paragraph | Table)[] = [];
  docs.forEach((d, di) => {
    if (di > 0) body.push(new Paragraph({ pageBreakBefore: true, children: [] }));
    // 章节主标题：加粗 + 金色下划线
    body.push(new Paragraph({
      spacing: { after: 160 },
      border: { bottom: { style: BorderStyle.SINGLE, size: 18, color: WD.gold, space: 6 } },
      children: [new TextRun({ text: `${stripInline(d.title)}${d.version && d.version > 1 ? `  v${d.version}` : ''}`, bold: true, size: 42, color: WD.ink })],
    }));
    if (d.totalScore != null || d.conclusion) { body.push(wSummary(d)); body.push(new Paragraph({ spacing: { after: 140 }, children: [] })); }
    if (d.radar?.length) body.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 140 }, children: [new ImageRun({ data: renderRadarPng(d.radar, '#B08A3E'), type: 'png', transformation: { width: 300, height: 300 } })] }));
    if (d.scores?.length) {
      const hasWeight = d.scores.some((s) => s.weight && s.weight.trim() && s.weight.trim() !== '—');
      const hasNote = d.scores.some((s) => s.note && s.note.trim());
      const header = ['维度', ...(hasWeight ? ['权重'] : []), '评分', ...(hasNote ? ['说明'] : [])];
      const weights = header.map((h) => (h === '说明' ? 4 : h === '维度' ? 3 : h === '权重' ? 1.3 : 1.2));
      const rows = d.scores.map((s) => [s.dimension, ...(hasWeight ? [s.weight?.trim() || '—'] : []), String(s.score), ...(hasNote ? [s.note?.trim() || '—'] : [])]);
      body.push(wHeading('评分维度', 26));
      body.push(wTable(header, rows, weights));
      body.push(new Paragraph({ spacing: { after: 140 }, children: [] }));
    }
    for (const c of blocksToDocx(d.markdown || '')) body.push(c);
    if (d.references?.length) {
      body.push(wHeading('参考来源', 26));
      d.references.forEach((r) => {
        const runs: (TextRun | ExternalHyperlink)[] = [
          new TextRun({ text: `[${r.n}] `, color: WD.gold, size: 18 }),
          new TextRun({ text: stripInline(r.title) + (r.site ? `（${r.site}）` : ''), size: 18, color: WD.ink }),
        ];
        if (r.url) runs.push(new ExternalHyperlink({ link: r.url, children: [new TextRun({ text: `  ${r.url}`, size: 16, color: WD.gold, underline: {} })] }));
        body.push(new Paragraph({ spacing: { after: 60 }, children: runs }));
      });
    }
    if (d.internalRefs?.length) body.push(new Paragraph({ spacing: { before: 80 }, children: [new TextRun({ text: 'BP 内部引用：' + d.internalRefs.map((r) => `p.${r.page}`).join('、'), size: 17, color: WD.faint })] }));
  });

  // 页眉：logo（左，放大 3×）+ 面包屑（右，制表位对齐）+ 紧贴其下的金色装饰线
  const headerLogoH = 90;
  const header = new Header({
    children: [new Paragraph({
      border: { bottom: { style: BorderStyle.SINGLE, size: 12, color: WD.gold, space: 1 } }, // space 收紧，缩小 logo 与装饰线间距
      tabStops: [{ type: TabStopType.RIGHT, position: CONTENT_W }],
      children: [
        ...(logo ? [new ImageRun({ data: logo.buf, type: 'png', transformation: { width: Math.round((headerLogoH * logo.w) / logo.h), height: headerLogoH } })] : []),
        new TextRun({ text: '\t投资分析报告 · ' + projectName, size: 17, color: WD.faint }),
      ],
    })],
  });
  // 页脚：细线 + 居中页码
  const footer = new Footer({
    children: [new Paragraph({
      alignment: AlignmentType.CENTER,
      border: { top: { style: BorderStyle.SINGLE, size: 6, color: WD.line, space: 4 } },
      children: [
        new TextRun({ text: 'AInvestor · 第 ', size: 16, color: WD.faint }),
        new TextRun({ children: [PageNumber.CURRENT], size: 16, color: WD.faint }),
        new TextRun({ text: ' 页', size: 16, color: WD.faint }),
      ],
    })],
  });

  const letter = { width: 12240, height: 15840 };
  const doc = new DocxDocument({
    sections: [
      { properties: { page: { size: letter, margin: { top: 720, bottom: 720, left: 1080, right: 1080 } } }, children: cover },
      {
        properties: { page: { size: letter, margin: { top: 2320, bottom: 1200, left: 1080, right: 1080, header: 520, footer: 560 } } },
        headers: { default: header }, footers: { default: footer }, children: body,
      },
    ],
  });
  return Buffer.from(await Packer.toBuffer(doc));
}

// ─── PDF（品牌化：封面 + 目录 + 页眉页脚页码 + 真表格 + 参考来源）───────────────
const scoreColor = (s: number) => (s >= 75 ? BRAND.good : s >= 55 ? BRAND.warn : BRAND.bad);

function renderPdf(docs: Document[], projectName: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    try {
      const PAGE_W = 612, PAGE_H = 792, M = 64;         // Letter，与模版一致
      const CW = PAGE_W - M * 2;                        // 内容宽
      const doc = new PDFDocument({ size: 'LETTER', margins: { top: 102, bottom: 64, left: M, right: M }, autoFirstPage: false, bufferPages: true });
      const chunks: Buffer[] = [];
      doc.on('data', (c: Buffer) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      const FT = CJK_FONT_PATH ? 'CN' : 'Helvetica';
      if (CJK_FONT_PATH) doc.registerFont('CN', CJK_FONT_PATH);
      const T = (t: string) => stripInline(t);

      // 页眉/页脚不在 pageAdded 里画：那会打断正在跨页流动的 continued 正文（造成首行错位/变大/串字）。
      // 顶部/底部空间由页面 margin（top:116/bottom:64）预留，chrome 统一在第二遍绘制。

      // ── 封面 ──
      doc.addPage();
      if (BRAND.coverBg) { try { doc.image(BRAND.coverBg, 0, 0, { width: PAGE_W, height: PAGE_H }); } catch { /* */ } }
      const cx = PAGE_W / 2;
      if (BRAND.logo) { try { doc.image(BRAND.logo, cx - 90, 150, { width: 180 }); } catch { /* */ } }
      doc.font(FT).fillColor(BRAND.ink);
      doc.fontSize(30).text(projectName, M, 330, { width: CW, align: 'center' });
      doc.moveTo(cx - 40, 380).lineTo(cx + 40, 380).lineWidth(1.5).strokeColor(BRAND.gold).stroke();
      doc.fontSize(19).fillColor(BRAND.ink).text('投资分析报告', M, 398, { width: CW, align: 'center' });
      const scope = docs.length === 1 ? docs[0].title : `含 ${docs.length} 份分析`;
      doc.fontSize(12).fillColor(BRAND.sub).text(scope, M, 432, { width: CW, align: 'center' });
      doc.fontSize(11).fillColor(BRAND.sub).text('撰写方：AInvestor', M, 640, { width: CW, align: 'center' });
      doc.fontSize(11).fillColor(BRAND.sub).text(new Date().toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' }), M, 658, { width: CW, align: 'center' });
      doc.fontSize(8.5).fillColor(BRAND.faint).text('机密 · 仅供内部投资决策使用', M, 700, { width: CW, align: 'center' });

      // ── 目录（多份时）──
      const tocEntries: { title: string; page: number }[] = [];
      const isBundle = docs.length > 1;
      let tocY: number[] = [];
      if (isBundle) {
        doc.addPage();
        doc.fillColor(BRAND.ink).fontSize(20);
        boldText(doc, FT, '目录', M, doc.y, {});
        doc.moveDown(0.8);
        docs.forEach((d, i) => {
          const y = doc.y;
          tocY.push(y);
          doc.fontSize(12).fillColor(BRAND.ink).text(`${i + 1}. ${T(d.title)}`, M, y, { continued: false });
          doc.moveDown(0.7);
        });
      }

      const BM = 64;                                 // 底边距
      const ensure = (h: number) => { if (doc.y + h > PAGE_H - BM) doc.addPage(); };

      // ── 各报告正文 ──
      docs.forEach((d) => {
        doc.addPage();
        tocEntries.push({ title: d.title, page: (doc as any).bufferedPageRange().count });
        // 章节主标题
        doc.fillColor(BRAND.ink).fontSize(21);
        boldText(doc, FT, `${T(d.title)}${d.version && d.version > 1 ? `  v${d.version}` : ''}`, M, doc.y, { width: CW });
        doc.moveTo(M, doc.y + 3).lineTo(M + 46, doc.y + 3).lineWidth(2.5).strokeColor(BRAND.gold).stroke();
        doc.moveDown(0.7);

        // 摘要区：评分块 + 结论
        if (d.totalScore != null || d.conclusion) {
          const boxY = doc.y, boxH = 62;
          doc.roundedRect(M, boxY, CW, boxH, 8).fill(BRAND.cream);
          if (d.totalScore != null) {
            const numTxt = String(d.totalScore);
            doc.font(FT).fontSize(30); const hNum = doc.heightOfString(numTxt, { width: 80 });
            doc.fontSize(9); const hLab = doc.heightOfString('综合评分', { width: 80 });
            const sy = boxY + (boxH - (hNum + hLab)) / 2; // 「数字+字样」整体垂直居中
            doc.fillColor(scoreColor(d.totalScore)).fontSize(30).text(numTxt, M + 12, sy, { width: 80, align: 'center' });
            doc.fillColor(BRAND.faint).fontSize(9).text('综合评分', M + 12, sy + hNum, { width: 80, align: 'center' });
          }
          const cxL = d.totalScore != null ? M + 104 : M + 16;
          if (d.conclusion) {
            const cw = M + CW - cxL - 16;
            doc.font(FT).fontSize(10.5);
            const ch = Math.min(boxH - 14, doc.heightOfString(T(d.conclusion), { width: cw }));
            doc.fillColor(BRAND.sub).text(T(d.conclusion), cxL, boxY + (boxH - ch) / 2, { width: cw, height: boxH - 12, ellipsis: true });
          }
          doc.y = boxY + boxH; doc.x = M; doc.moveDown(0.6);
        }
        // 雷达图（居中，适中尺寸）—— 先保证整图不跨页
        if (d.radar?.length) {
          try { ensure(214); const png = renderRadarPng(d.radar, BRAND.gold); doc.image(png, cx - 100, doc.y, { width: 200 }); doc.y += 204; doc.x = M; doc.moveDown(0.3); } catch { /* */ }
        }

        // 评分维度表（各维度得分/权重/说明）
        if (d.scores?.length) {
          ensure(64);
          const hy0 = doc.y;
          doc.rect(M, hy0, 3, 15).fill(BRAND.gold);
          doc.fillColor(BRAND.ink).fontSize(13);
          boldText(doc, FT, '评分维度', M + 10, hy0 - 1, { width: CW - 10 });
          doc.x = M; doc.moveDown(0.4);
          const hasWeight = d.scores.some((s) => s.weight && s.weight.trim() && s.weight.trim() !== '—');
          const hasNote = d.scores.some((s) => s.note && s.note.trim());
          const header = ['维度', ...(hasWeight ? ['权重'] : []), '评分', ...(hasNote ? ['说明'] : [])];
          const weights = header.map((h) => (h === '说明' ? 4 : h === '维度' ? 3 : h === '权重' ? 1.3 : 1.2));
          const rows = d.scores.map((s) => [
            s.dimension,
            ...(hasWeight ? [s.weight?.trim() || '—'] : []),
            String(s.score),
            ...(hasNote ? [s.note?.trim() || '—'] : []),
          ]);
          drawTable(doc, header, rows, M, CW, FT, weights);
          doc.moveDown(0.6);
        }

        // 正文
        for (const b of parseBlocks(d.markdown || '')) {
          if (b.type === 'heading') {
            doc.moveDown(b.depth === 1 ? 0.6 : 0.35);
            ensure(b.depth === 1 ? 40 : 34);
            if (b.depth === 1) {
              doc.fillColor(BRAND.gold).fontSize(4).text(' ', M, doc.y); // 微调基线
              const hy = doc.y;
              doc.rect(M, hy, 3, 15).fill(BRAND.gold);
              doc.fillColor(BRAND.ink).fontSize(14.5);
              boldText(doc, FT, T(b.text), M + 10, hy - 1, { width: CW - 10 });
            } else {
              doc.fillColor(BRAND.ink).fontSize(12);
              boldText(doc, FT, T(b.text), M, doc.y, { width: CW });
            }
            doc.x = M; doc.moveDown(0.25);
          } else if (b.type === 'para') {
            ensure(22);
            // A：行距 3.5→4.5、段后 0.35→0.55，给正文呼吸感
            drawCiteText(doc, FT, b.text, M, { width: CW, align: 'justify', lineGap: 4.5, size: 10.5, color: BRAND.ink });
            doc.x = M; doc.moveDown(0.55);
          } else if (b.type === 'quote') {
            // 次级内容（如背景调查「外部核验」）：左缩进 + 浅色 + 金色左边条
            ensure(24);
            const qy = doc.y;
            drawCiteText(doc, FT, b.text, M + 16, { width: CW - 16, align: 'justify', lineGap: 4.5, size: 10.5, color: BRAND.sub });
            doc.rect(M + 2, qy, 2.5, Math.max(10, doc.y - qy)).fill(BRAND.goldSoft);
            doc.fillColor(BRAND.ink); doc.x = M; doc.moveDown(0.55);
          } else if (b.type === 'list') {
            b.items.forEach((it) => {
              ensure(18);
              const y = doc.y;
              doc.fillColor(BRAND.gold).font(FT).fontSize(10.5).text('•', M + 6, y, { lineBreak: false });
              doc.y = y;
              drawCiteText(doc, FT, it, M + 20, { width: CW - 20, align: 'left', lineGap: 4, size: 10.5, color: BRAND.ink });
              doc.x = M; doc.moveDown(0.32);
            });
            doc.moveDown(0.3);
          } else if (b.type === 'code') {
            doc.fillColor(BRAND.sub).fontSize(9).text(b.text, { width: CW });
            doc.moveDown(0.3);
          } else if (b.type === 'table') {
            drawTable(doc, b.header, b.rows, M, CW, FT);
            doc.moveDown(0.5);
          }
        }

        // 参考来源
        if (d.references?.length) {
          doc.moveDown(0.5);
          if (doc.y > PAGE_H - 130) doc.addPage();
          doc.rect(M, doc.y, 3, 15).fill(BRAND.gold);
          doc.fillColor(BRAND.ink).fontSize(13);
          boldText(doc, FT, '参考来源', M + 10, doc.y - 1, { width: CW - 10 });
          doc.moveDown(0.4);
          d.references.forEach((r) => {
            if (doc.y > PAGE_H - 76) doc.addPage(); // 避免序号与标题被分页拆开
            const y = doc.y;
            doc.fillColor(BRAND.gold).fontSize(9).text(`[${r.n}]`, M, y, { width: 24 });
            doc.fillColor(BRAND.ink).fontSize(9).text(T(r.title) + (r.site ? `（${r.site}）` : ''), M + 26, y, { width: CW - 26, lineGap: 1.5 });
            if (r.url) doc.fillColor(BRAND.gold).fontSize(8).text(r.url, M + 26, doc.y, { width: CW - 26, link: r.url, underline: true });
            doc.fillColor(BRAND.ink).moveDown(0.35);
          });
        }
        if (d.internalRefs?.length) {
          doc.moveDown(0.3);
          doc.fillColor(BRAND.faint).fontSize(8.5).text('BP 内部引用：' + d.internalRefs.map((r) => `p.${r.page}`).join('、'), { width: CW });
        }
      });

      // ── 第二遍：统一绘制页眉/页脚/页码（此刻无正在流动的正文，绝不打断跨页段落）──
      const range = doc.bufferedPageRange();
      const total = range.count;
      const coverCount = 1 + (isBundle ? 1 : 0); // 封面(+目录) 不编号、不加 chrome
      const logoH = 33;                          // logo 高度（封面另算）
      const bandCenter = 48;                     // 页眉内容竖直中心线（logo/文字/面包屑共用）
      const logoY = bandCenter - logoH / 2;
      const ruleY = logoY + logoH + 10;          // 装饰线与 logo 间距缩小一半（原 ~21 → ~10）
      for (let i = 0; i < total; i++) {
        doc.switchToPage(range.start + i);
        if (i < coverCount) continue; // 封面/目录保持纯净
        const mb = doc.page.margins.bottom; doc.page.margins.bottom = 0; // 防止写 chrome 触发新页
        // 页眉左上：logo 标记 + AInvestor 文字（品牌组合，与右侧面包屑竖直居中对齐）
        if (BRAND.logo) { try { doc.image(BRAND.logo, M, logoY, { height: logoH }); } catch { /* */ } }
        doc.font(FT).fontSize(16).fillColor(BRAND.ink); // 文字缩小为原 2/3（24→16）
        boldText(doc, FT, 'AInvestor', M + logoH + 7, bandCenter - doc.currentLineHeight() / 2, { lineBreak: false });
        // 右侧面包屑（同一中心线）
        doc.font(FT).fontSize(9).fillColor(BRAND.faint);
        doc.text('投资分析报告 · ' + projectName, M, bandCenter - doc.currentLineHeight() / 2, { width: CW, align: 'right', lineBreak: false });
        doc.moveTo(M, ruleY).lineTo(PAGE_W - M, ruleY).lineWidth(1).strokeColor(BRAND.gold).stroke();
        // 页脚：细线 + 居中页码
        doc.moveTo(M, PAGE_H - 48).lineTo(PAGE_W - M, PAGE_H - 48).lineWidth(0.5).strokeColor(BRAND.line).stroke();
        doc.font(FT).fontSize(8.5).fillColor(BRAND.faint)
          .text(`AInvestor · 第 ${i - coverCount + 1} / ${total - coverCount} 页`, M, PAGE_H - 42, { width: CW, align: 'center', lineBreak: false });
        doc.page.margins.bottom = mb;
      }
      // 补目录页码
      if (isBundle && tocY.length === tocEntries.length) {
        doc.switchToPage(range.start + 1); // 目录页
        tocEntries.forEach((e, i) => {
          const n = e.page - coverCount; // 该报告首页的"内容页码"
          doc.font(FT).fontSize(12).fillColor(BRAND.faint).text(String(n), M, tocY[i], { width: CW, align: 'right' });
        });
      }

      doc.end();
    } catch (e) {
      reject(e);
    }
  });
}

// 伪加粗：中文字体仅有 Regular 字重，用同色微偏移双描给标题加粗（跨平台稳定，无需额外字体文件）
function boldText(doc: PDFKit.PDFDocument, FT: string, text: string, x: number, y: number, opts: PDFKit.Mixins.TextOptions) {
  doc.font(FT).text(text, x, y, opts);
  const endY = doc.y, endX = doc.x;
  doc.font(FT).text(text, x + 0.35, y, opts); // 第二遍微偏移，加粗字形
  doc.y = endY; doc.x = endX;                 // 复位光标，避免二次描字推动排版
}

// 正文文字：把引用标记（〔…〕/【…】/[n]）弱化为金色小字，其余按正文渲染；用 continued 串接保持同一段
// 行内切分：引用（〔…〕/【…】/[n]）+ 状态标签 ⟦…⟧
const INLINE_RE = /(〔[^〕]*〕|【[^】]*】|\[\d+\](?:\s*\[\d+\])*|⟦[^⟧]+⟧)/g;
const STATUS_COLOR_PDF: Record<string, string> = { 印证: BRAND.good, 矛盾: BRAND.bad, 缺口: BRAND.faint, '仅BP': BRAND.sub, 外部补充: BRAND.warn };
function drawCiteText(
  doc: PDFKit.PDFDocument, FT: string, text: string, x: number,
  opts: { width: number; align?: 'left' | 'justify'; lineGap?: number; size?: number; color?: string },
) {
  const size = opts.size ?? 10.5;
  const color = opts.color ?? BRAND.ink;
  const segs = String(text).split(INLINE_RE).filter((s) => s != null && s !== '');
  if (segs.length <= 1 && !/^⟦[^⟧]+⟧$/.test(text.trim())) {
    doc.font(FT).fontSize(size).fillColor(color).text(stripInline(text), x, doc.y, { width: opts.width, align: opts.align, lineGap: opts.lineGap });
    return;
  }
  segs.forEach((seg, i) => {
    const last = i === segs.length - 1;
    const runOpts = { width: opts.width, align: opts.align, lineGap: opts.lineGap, continued: !last };
    const pos: number[] = i === 0 ? [x, doc.y] : [];
    const sw = seg.match(/^⟦([^⟧]+)⟧$/);
    if (sw) {
      (doc.font(FT).fontSize(size).fillColor(STATUS_COLOR_PDF[sw[1]] ?? BRAND.sub) as any).text(sw[1], ...pos, runOpts);
    } else if (isCite(seg)) {
      (doc.font(FT).fontSize(size - 2.3).fillColor(BRAND.goldSoft) as any).text(stripInline(seg), ...pos, runOpts);
    } else {
      (doc.font(FT).fontSize(size).fillColor(color) as any).text(stripInline(seg), ...pos, runOpts);
    }
  });
}

// 真表格：表头金底 + 边框 + 斑马纹；weights 给定各列宽度比例（缺省等宽）
function drawTable(doc: PDFKit.PDFDocument, header: string[], rows: string[][], M: number, CW: number, FT: string, weights?: number[]) {
  const cols = header.length || 1;
  const w = weights && weights.length === cols ? weights : header.map(() => 1);
  const wsum = w.reduce((a, b) => a + b, 0);
  const colW = w.map((x) => (CW * x) / wsum);
  const colX = colW.map((_, i) => M + colW.slice(0, i).reduce((a, b) => a + b, 0));
  const pad = 5;
  const cell = (t: string) => humanizeJson(t || '').replace(/\s+/g, ' ').trim();
  const measure = (cells: string[], size: number) => {
    doc.font(FT).fontSize(size);
    return Math.max(...cells.map((c, i) => doc.heightOfString(cell(stripInline(c)), { width: colW[i] - pad * 2 }))) + pad * 2;
  };
  const drawRow = (cells: string[], y: number, opts: { header?: boolean; zebra?: boolean }) => {
    const size = opts.header ? 9.5 : 9;
    const h = measure(cells, size);
    if (y + h > 792 - 64) { doc.addPage(); y = doc.y; }
    if (opts.header) doc.rect(M, y, CW, h).fill(BRAND.gold);
    else if (opts.zebra) doc.rect(M, y, CW, h).fill('#FBF9F3');
    cells.forEach((c, i) => {
      const alignNum = !opts.header && cols >= 2 && header[i] === '评分';
      doc.font(FT).fontSize(size).fillColor(opts.header ? '#fff' : BRAND.ink)
        .text(cell(stripInline(c)), colX[i] + pad, y + pad, { width: colW[i] - pad * 2, align: alignNum ? 'right' : 'left' });
    });
    // 边框
    doc.strokeColor(BRAND.line).lineWidth(0.5);
    for (let i = 0; i < cols; i++) doc.moveTo(colX[i], y).lineTo(colX[i], y + h).stroke();
    doc.moveTo(M + CW, y).lineTo(M + CW, y + h).stroke();
    doc.moveTo(M, y).lineTo(M + CW, y).stroke();
    doc.moveTo(M, y + h).lineTo(M + CW, y + h).stroke();
    return y + h;
  };
  let y = drawRow(header, doc.y, { header: true });
  rows.forEach((r, i) => { y = drawRow(r, y, { zebra: i % 2 === 1 }); });
  doc.y = y; doc.x = M;
}

// ─── PPT ─────────────────────────────────────────────────────────────────────
async function renderPptx(docs: Document[], projectName: string): Promise<Buffer> {
  const pptx = new PptxCtor();
  pptx.layout = 'LAYOUT_WIDE';
  const cover = pptx.addSlide();
  cover.background = { color: '0F172A' };
  cover.addText(projectName, { x: 0.6, y: 2.4, w: 12, h: 1, fontSize: 38, bold: true, color: 'FFFFFF' });
  cover.addText('AInvestor · AI 投资分析', { x: 0.6, y: 6.4, w: 12, h: 0.4, fontSize: 12, color: '94A3B8' });

  for (const d of docs) {
    if (d.kind === 'deck' && d.content?.slides?.length) {
      // deck：一页幻灯片一映射
      d.content.slides.forEach((s) => {
        const sl = pptx.addSlide();
        sl.addText(s.title, { x: 0.5, y: 0.4, w: 12, h: 0.8, fontSize: 24, bold: true, color: '0F172A' });
        sl.addText((s.bullets || []).map((b) => ({ text: b, options: { bullet: true } })), { x: 0.6, y: 1.4, w: 12, h: 5, fontSize: 15, color: '334155' });
      });
      continue;
    }
    // report/memo：标题页 + 雷达图 + 正文要点分页
    const head = pptx.addSlide();
    head.addText(`${d.title}${d.version && d.version > 1 ? ` (v${d.version})` : ''}`, { x: 0.5, y: 0.4, w: 12, h: 0.8, fontSize: 26, bold: true, color: '0F172A' });
    if (d.totalScore != null) head.addText(`综合评分：${d.totalScore}`, { x: 0.5, y: 1.2, w: 6, h: 0.5, fontSize: 16, bold: true, color: '10B981' });
    if (d.conclusion) head.addText(d.conclusion, { x: 0.5, y: 1.8, w: 12, h: 1.2, fontSize: 14, color: '334155' });
    if (d.radar?.length) {
      const png = renderRadarPng(d.radar);
      head.addImage({ data: `data:image/png;base64,${png.toString('base64')}`, x: 8.5, y: 3.2, w: 3.6, h: 3.6 });
    }
    // 正文：取列表/段落要点，每 6 条一页
    const points: string[] = [];
    for (const b of parseBlocks(d.markdown || '')) {
      if (b.type === 'heading') points.push(`【${stripInline(b.text)}】`);
      else if (b.type === 'list') b.items.forEach((it) => points.push(stripInline(it)));
      else if (b.type === 'para') points.push(stripInline(b.text).slice(0, 160));
    }
    for (let i = 0; i < points.length; i += 6) {
      const sl = pptx.addSlide();
      sl.addText(d.title, { x: 0.5, y: 0.3, w: 12, h: 0.5, fontSize: 14, color: '94A3B8' });
      sl.addText(points.slice(i, i + 6).map((p) => ({ text: p, options: { bullet: !p.startsWith('【') } })), { x: 0.6, y: 1.0, w: 12, h: 5.5, fontSize: 14, color: '334155' });
    }
  }
  const out = await pptx.write({ outputType: 'nodebuffer' });
  return out as Buffer;
}

// ─── 背景调查总览 → 可导出文档 ────────────────────────────────────────────────
// 模块 + 字段标签（与前端 OverviewView 的 MODULES 保持一致）
const OV_MODULES: { key: OverviewModuleKey; label: string; fields: { id: string; label: string }[] }[] = [
  { key: 'positioning', label: '定位', fields: [{ id: 'oneLiner', label: '一句话定位' }, { id: 'sector', label: '赛道' }, { id: 'stage', label: '阶段' }, { id: 'location', label: '地点' }] },
  { key: 'team', label: '团队', fields: [{ id: 'members', label: '核心成员' }, { id: 'size', label: '团队规模' }, { id: 'equity', label: '股权结构' }] },
  { key: 'product', label: '产品与技术', fields: [{ id: 'form', label: '产品形态' }, { id: 'rdStage', label: '研发阶段' }, { id: 'moat', label: '技术壁垒' }, { id: 'ip', label: '知识产权' }] },
  { key: 'market', label: '市场', fields: [{ id: 'size', label: '市场规模' }, { id: 'growth', label: '增长率' }, { id: 'customer', label: '目标客户' }, { id: 'policy', label: '政策趋势' }] },
  { key: 'competition', label: '竞争', fields: [{ id: 'competitors', label: '主要竞品' }, { id: 'diff', label: '差异化' }, { id: 'landscape', label: '格局判断' }] },
  { key: 'businessModel', label: '商业模式', fields: [{ id: 'revenue', label: '收入来源' }, { id: 'customerType', label: '客户类型' }, { id: 'unitEcon', label: '单位经济' }] },
  { key: 'traction', label: '牵引/进展', fields: [{ id: 'revenueHist', label: '历史营收' }, { id: 'keyCustomers', label: '关键客户' }, { id: 'milestones', label: '里程碑' }, { id: 'scale', label: '规模指标' }] },
  { key: 'financials', label: '财务', fields: [{ id: 'histFin', label: '历史财务' }, { id: 'forecast', label: '财务预测' }, { id: 'grossMargin', label: '毛利率' }] },
  { key: 'funding', label: '融资诉求', fields: [{ id: 'round', label: '本轮' }, { id: 'use', label: '资金用途' }, { id: 'history', label: '历史轮次' }] },
  { key: 'risk', label: '风险', fields: [{ id: 'risks', label: '风险点' }] },
];
const OV_STATUS: Record<string, string> = { verify: '印证', conflict: '矛盾', gap: '缺口', bp: '仅BP', ext: '外部补充' };
const clean = (s?: string) => humanizeJson(s).replace(/\s+/g, ' ').trim();

/**
 * 把背景调查总览渲染成可导出的 Document（复用统一导出管线）。
 * 排版：每个字段一个全宽分块（字段名 + 语义色状态标签 ⟦…⟧，下接 BP / 外部核验 全宽段落），
 * 取代原「4 等宽表格」——长段落不再被压进 25% 窄柱、每行约 10 字换行的糟糕观感。
 */
export function overviewToDocument(overview: ProjectOverview, projectName: string): Document {
  const lines: string[] = [];
  const push = (block: string) => { lines.push(block, ''); }; // 每块后补空行 → marked 视为独立段落
  push(`> 档案完整度 ${overview.completeness}%`);
  for (const m of OV_MODULES) {
    const mod = overview.modules[m.key];
    if (!mod) continue;
    const fields = m.fields
      .map((f) => ({ f, fd: mod.fields?.[f.id] }))
      .filter((x) => x.fd && (x.fd.bp?.value || x.fd.ext?.value));
    if (!fields.length && !mod.background?.text) continue;
    push(`## ${m.label}`);
    for (const { f, fd } of fields) {
      push(`**${f.label}**　⟦${OV_STATUS[fd!.status] ?? fd!.status}⟧`);
      const bp = clean(fd!.bp?.value);
      const ext = clean(fd!.ext?.value);
      if (bp) push(`**项目方陈述**　${bp}`); // 主：项目方自述（原「BP」，改用更友好的措辞）
      if (ext) push(`> **外部核验**　${ext}`); // 次：外部核验 → 引用块（缩进+浅色+左边条）
    }
    if (mod.background?.text) push(`**行业背景**　${clean(mod.background.text)}`);
    if (mod.references?.length) {
      // 参考来源作为一个列表块（连续行，块间不留空行），末尾补空行
      lines.push('参考来源：');
      for (const r of mod.references) lines.push(`- [${r.n}] ${r.title}${r.site ? `（${r.site}）` : ''} ${r.url}`);
      lines.push('');
    }
  }
  const now = new Date().toISOString();
  return {
    id: `overview_${projectName}`,
    projectId: '',
    runId: '',
    agentId: 'investment_director',
    kind: 'report',
    title: '背景调查报告',
    markdown: lines.join('\n'),
    status: 'ready',
    createdAt: now,
    updatedAt: now,
  };
}

// ─── 对外统一入口 ─────────────────────────────────────────────────────────────
export async function exportDocuments(docs: Document[], format: ExportFormat, projectName: string): Promise<{ buffer: Buffer; ext: string; mime: string }> {
  if (format === 'pdf') return { buffer: await renderPdf(docs, projectName), ext: 'pdf', mime: 'application/pdf' };
  if (format === 'ppt') return { buffer: await renderPptx(docs, projectName), ext: 'pptx', mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' };
  return { buffer: await renderWord(docs, projectName), ext: 'docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
}
