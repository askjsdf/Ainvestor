import { Document, Packer, Paragraph, HeadingLevel, TextRun } from 'docx';
import PptxGenJS from 'pptxgenjs';
import type { Report } from '@ainvestor/shared';

/** markdown 行 → docx 段落（轻量转换：标题/列表/表格行/正文） */
function mdLineToParagraph(line: string): Paragraph | null {
  const t = line.trim();
  if (!t) return null;
  if (t.startsWith('### ')) return new Paragraph({ text: t.slice(4), heading: HeadingLevel.HEADING_3 });
  if (t.startsWith('## ')) return new Paragraph({ text: t.slice(3), heading: HeadingLevel.HEADING_2 });
  if (t.startsWith('# ')) return new Paragraph({ text: t.slice(2), heading: HeadingLevel.HEADING_1 });
  if (t.startsWith('|')) {
    const cells = t.split('|').map((c) => c.trim()).filter(Boolean);
    if (cells.every((c) => /^[-:]+$/.test(c))) return null; // 分隔行
    return new Paragraph({ children: [new TextRun({ text: cells.join('   ') })] });
  }
  if (t.startsWith('- ') || t.startsWith('* ')) return new Paragraph({ text: t.slice(2), bullet: { level: 0 } });
  return new Paragraph({ children: [new TextRun(t.replace(/\*\*/g, ''))] });
}

export async function generateWord(title: string, projectName: string, reports: Report[]): Promise<Buffer> {
  const children: Paragraph[] = [
    new Paragraph({ text: `${projectName} · ${title}`, heading: HeadingLevel.TITLE }),
    new Paragraph({ children: [new TextRun({ text: `生成时间：${new Date().toLocaleString('zh-CN')}`, italics: true, color: '888888' })] }),
  ];
  if (reports.length === 0) {
    children.push(new Paragraph({ text: '（暂无分析报告，请先运行分析流程）' }));
  }
  for (const r of reports) {
    children.push(new Paragraph({ text: r.title, heading: HeadingLevel.HEADING_1 }));
    if (r.totalScore != null) children.push(new Paragraph({ children: [new TextRun({ text: `综合评分：${r.totalScore}`, bold: true })] }));
    if (r.conclusion) children.push(new Paragraph({ children: [new TextRun({ text: `结论：${r.conclusion}`, bold: true })] }));
    for (const line of (r.markdown || '').split('\n')) {
      const p = mdLineToParagraph(line);
      if (p) children.push(p);
    }
  }
  const doc = new Document({ sections: [{ children }] });
  return Buffer.from(await Packer.toBuffer(doc));
}

export async function generatePptx(title: string, projectName: string, reports: Report[]): Promise<Buffer> {
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE';

  const cover = pptx.addSlide();
  cover.background = { color: '0F172A' };
  cover.addText(projectName, { x: 0.6, y: 2.2, w: 12, h: 1, fontSize: 40, bold: true, color: 'FFFFFF' });
  cover.addText(title, { x: 0.6, y: 3.3, w: 12, h: 0.6, fontSize: 22, color: '10B981' });
  cover.addText('AInvestor · AI 投资分析', { x: 0.6, y: 6.5, w: 12, h: 0.4, fontSize: 12, color: '94A3B8' });

  for (const r of reports) {
    const s = pptx.addSlide();
    s.addText(r.title, { x: 0.5, y: 0.4, w: 12, h: 0.7, fontSize: 26, bold: true, color: '0F172A' });
    if (r.totalScore != null) s.addText(`综合评分：${r.totalScore}`, { x: 0.5, y: 1.2, w: 6, h: 0.5, fontSize: 16, color: '10B981', bold: true });
    if (r.conclusion) s.addText(r.conclusion, { x: 0.5, y: 1.8, w: 12, h: 1, fontSize: 14, color: '334155' });
    if (r.scores?.length) {
      const rows = [
        [{ text: '维度' }, { text: '评分' }],
        ...r.scores.slice(0, 8).map((sc) => [{ text: sc.dimension }, { text: String(sc.score) }]),
      ];
      s.addTable(rows, { x: 0.5, y: 3.0, w: 6, fontSize: 11, border: { type: 'solid', color: 'E2E8F0', pt: 1 }, color: '334155' });
    }
  }
  const out = await pptx.write({ outputType: 'nodebuffer' });
  return out as Buffer;
}
