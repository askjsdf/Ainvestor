/**
 * 统一导出服务：Document(report/memo/deck) → Word / PDF / PPT。
 * markdown 走 AST（marked）解析为结构化块，三格式一致渲染；雷达图服务端渲成 PNG 嵌入。
 */
import { marked, type Tokens } from 'marked';
import { Document as DocxDocument, Packer, Paragraph, HeadingLevel, TextRun, Table, TableRow, TableCell, WidthType, ImageRun } from 'docx';
import PptxGenJS from 'pptxgenjs';
import PDFDocument from 'pdfkit';

import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { existsSync } from 'node:fs';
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

// ─── 清洗：去掉图表 JSON 代码块 / 残留 [SCORES] ──────────────────────────────
export function cleanMarkdown(md: string): string {
  return (md || '')
    .replace(/```json[\s\S]*?```\s*/g, '')
    .replace(/```[\s\S]*?"type":\s*["']chart["'][\s\S]*?```\s*/g, '')
    .replace(/\[SCORES\][\s\S]*?\[\/SCORES\]/g, '')
    .trim();
}

const stripInline = (t: string) =>
  t.replace(/\*\*(.+?)\*\*/g, '$1').replace(/\*(.+?)\*/g, '$1').replace(/`(.+?)`/g, '$1').replace(/\[(.+?)\]\([^)]*\)/g, '$1');

// ─── markdown → 结构化块 ────────────────────────────────────────────────────
type Block =
  | { type: 'heading'; depth: number; text: string }
  | { type: 'para'; text: string }
  | { type: 'list'; ordered: boolean; items: string[] }
  | { type: 'table'; header: string[]; rows: string[][] }
  | { type: 'code'; text: string };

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
        blocks.push({ type: 'para', text: (tok as Tokens.Paragraph).text });
        break;
      }
      case 'blockquote': {
        blocks.push({ type: 'para', text: (tok as Tokens.Blockquote).text });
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

// ─── Word ───────────────────────────────────────────────────────────────────
function inlineRuns(text: string): TextRun[] {
  // 仅处理 **加粗**，其余去标记
  const parts = text.split(/(\*\*[^*]+\*\*)/g).filter(Boolean);
  return parts.map((p) =>
    p.startsWith('**') && p.endsWith('**')
      ? new TextRun({ text: stripInline(p.slice(2, -2)), bold: true })
      : new TextRun({ text: stripInline(p) }),
  );
}

function blocksToDocx(md: string): (Paragraph | Table)[] {
  const out: (Paragraph | Table)[] = [];
  for (const b of parseBlocks(md)) {
    if (b.type === 'heading') {
      const level = b.depth === 1 ? HeadingLevel.HEADING_1 : b.depth === 2 ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_3;
      out.push(new Paragraph({ text: stripInline(b.text), heading: level }));
    } else if (b.type === 'para') {
      out.push(new Paragraph({ children: inlineRuns(b.text) }));
    } else if (b.type === 'list') {
      b.items.forEach((it) => out.push(new Paragraph({ children: inlineRuns(it), bullet: { level: 0 } })));
    } else if (b.type === 'code') {
      out.push(new Paragraph({ children: [new TextRun({ text: b.text, font: 'Courier New' })] }));
    } else if (b.type === 'table') {
      const row = (cells: string[], header: boolean) =>
        new TableRow({
          children: cells.map(
            (c) => new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: stripInline(c), bold: header })] })] }),
          ),
        });
      out.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: [row(b.header, true), ...b.rows.map((r) => row(r, false))] }));
    }
  }
  return out;
}

async function renderWord(docs: Document[], projectName: string): Promise<Buffer> {
  const children: (Paragraph | Table)[] = [
    new Paragraph({ text: projectName, heading: HeadingLevel.TITLE }),
    new Paragraph({ children: [new TextRun({ text: `生成时间：${new Date().toLocaleString('zh-CN')}`, italics: true, color: '888888' })] }),
  ];
  for (const d of docs) {
    children.push(new Paragraph({ text: `${d.title}${d.version && d.version > 1 ? ` (v${d.version})` : ''}`, heading: HeadingLevel.HEADING_1 }));
    if (d.totalScore != null) children.push(new Paragraph({ children: [new TextRun({ text: `综合评分：${d.totalScore}`, bold: true })] }));
    if (d.conclusion) children.push(new Paragraph({ children: [new TextRun({ text: `结论：${d.conclusion}`, bold: true })] }));
    if (d.radar?.length) {
      const png = renderRadarPng(d.radar);
      children.push(new Paragraph({ children: [new ImageRun({ data: png, transformation: { width: 320, height: 320 }, type: 'png' })] }));
    }
    if (d.scores?.length) {
      children.push(
        new Table({
          width: { size: 60, type: WidthType.PERCENTAGE },
          rows: [
            new TableRow({ children: ['维度', '评分'].map((h) => new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: h, bold: true })] })] })) }),
            ...d.scores.map(
              (s) => new TableRow({ children: [s.dimension, String(s.score)].map((v) => new TableCell({ children: [new Paragraph(v)] })) }),
            ),
          ],
        }),
      );
    }
    for (const c of blocksToDocx(d.markdown || '')) children.push(c);
  }
  const doc = new DocxDocument({ sections: [{ children }] });
  return Buffer.from(await Packer.toBuffer(doc));
}

// ─── PDF ─────────────────────────────────────────────────────────────────────
function renderPdf(docs: Document[], projectName: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({ size: 'A4', margin: 50, autoFirstPage: true });
      const chunks: Buffer[] = [];
      doc.on('data', (c: Buffer) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      // 注册中文字体，全文使用（否则中文乱码）
      const FT = CJK_FONT_PATH ? 'CN' : 'Helvetica';
      if (CJK_FONT_PATH) doc.registerFont('CN', CJK_FONT_PATH);
      doc.font(FT);
      doc.fontSize(20).text(projectName, { underline: false });
      doc.moveDown(0.3).fontSize(9).fillColor('#888').text(`生成时间：${new Date().toLocaleString('zh-CN')}`);
      doc.fillColor('#000');
      docs.forEach((d, di) => {
        if (di > 0) doc.moveDown(1);
        doc.moveDown(0.6).fontSize(16).text(`${d.title}${d.version && d.version > 1 ? ` (v${d.version})` : ''}`);
        if (d.totalScore != null) doc.fontSize(11).fillColor('#10b981').text(`Score: ${d.totalScore}`).fillColor('#000');
        if (d.conclusion) doc.fontSize(10).fillColor('#334155').text(stripInline(d.conclusion)).fillColor('#000');
        if (d.radar?.length) {
          try {
            const png = renderRadarPng(d.radar);
            doc.moveDown(0.4).image(png, { width: 240 });
          } catch { /* ignore image */ }
        }
        doc.moveDown(0.4);
        for (const b of parseBlocks(d.markdown || '')) {
          if (b.type === 'heading') doc.moveDown(0.3).fontSize(b.depth === 1 ? 14 : b.depth === 2 ? 12 : 11).text(stripInline(b.text));
          else if (b.type === 'para') doc.fontSize(10).text(stripInline(b.text));
          else if (b.type === 'list') b.items.forEach((it) => doc.fontSize(10).text(`• ${stripInline(it)}`, { indent: 12 }));
          else if (b.type === 'code') doc.fontSize(9).text(b.text);
          else if (b.type === 'table') {
            doc.fontSize(10).text(b.header.map(stripInline).join('  |  '));
            b.rows.forEach((r) => doc.fontSize(9).fillColor('#444').text(r.map(stripInline).join('  |  ')).fillColor('#000'));
          }
        }
      });
      doc.end();
    } catch (e) {
      reject(e);
    }
  });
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
const cell = (s?: string) => (s ?? '').replace(/\s+/g, ' ').replace(/\|/g, '/').trim() || '—';

/** 把背景调查总览渲染成一个可导出的 Document（复用统一导出管线） */
export function overviewToDocument(overview: ProjectOverview, projectName: string): Document {
  const lines: string[] = [`> 档案完整度 ${overview.completeness}%`];
  for (const m of OV_MODULES) {
    const mod = overview.modules[m.key];
    if (!mod) continue;
    const rows: string[] = [];
    for (const f of m.fields) {
      const fd = mod.fields?.[f.id];
      if (!fd) continue;
      const bp = fd.bp?.value ?? '';
      const ext = fd.ext?.value ?? '';
      if (!bp && !ext) continue;
      rows.push(`| ${f.label} | ${cell(bp)} | ${cell(ext)} | ${OV_STATUS[fd.status] ?? fd.status} |`);
    }
    if (!rows.length && !mod.background?.text) continue;
    lines.push(`\n## ${m.label}`);
    if (rows.length) {
      lines.push('| 字段 | BP | 外部核验 | 对账 |', '| --- | --- | --- | --- |', ...rows);
    }
    if (mod.background?.text) lines.push(`\n**行业背景**：${mod.background.text}`);
    if (mod.references?.length) {
      lines.push('\n参考来源：');
      for (const r of mod.references) lines.push(`- [${r.n}] ${r.title}${r.site ? `（${r.site}）` : ''} ${r.url}`);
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
