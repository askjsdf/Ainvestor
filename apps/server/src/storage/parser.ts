import * as XLSX from 'xlsx';
import mammoth from 'mammoth';
import JSZip from 'jszip';
import WordExtractor from 'word-extractor';
import { extractText, getDocumentProxy } from 'unpdf';
import type { SourceKind } from '@ainvestor/shared';

export function guessKind(name: string): SourceKind {
  const n = name.toLowerCase();
  if (n.endsWith('.ppt') || n.endsWith('.pptx')) return 'ppt';
  if (n.endsWith('.xlsx') || n.endsWith('.xls') || n.endsWith('.csv')) return 'excel';
  if (n.endsWith('.doc') || n.endsWith('.docx') || n.endsWith('.md') || n.endsWith('.txt')) return 'doc';
  if (/\.(mp3|m4a|wav)$/.test(n)) return 'audio';
  if (/\.(png|jpg|jpeg|gif)$/.test(n)) return 'image';
  return 'pdf';
}

export function humanSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** 解码 XML 实体（pptx 文本里会有 &amp; &#xNN; 等） */
function decodeXmlEntities(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&amp;/g, '&');
}

/** 从 .pptx（OOXML zip）抽取每页幻灯片文本 */
async function parsePptx(buf: Buffer): Promise<string> {
  const zip = await JSZip.loadAsync(buf);
  const slideNames = Object.keys(zip.files)
    .filter((p) => /^ppt\/slides\/slide\d+\.xml$/.test(p))
    .sort((a, b) => {
      const na = Number(a.match(/slide(\d+)\.xml$/)?.[1] ?? 0);
      const nb = Number(b.match(/slide(\d+)\.xml$/)?.[1] ?? 0);
      return na - nb;
    });

  const pages: string[] = [];
  for (let i = 0; i < slideNames.length; i++) {
    const xml = await zip.files[slideNames[i]].async('string');
    const runs = [...xml.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((m) => decodeXmlEntities(m[1]));
    const text = runs.join(' ').replace(/\s+/g, ' ').trim();
    if (text) pages.push(`# 第 ${i + 1} 页\n${text}`);
  }
  return pages.join('\n\n').trim();
}

/** 解析文件为纯文本（best-effort，失败返回空串） */
export async function parseFile(buf: Buffer, name: string): Promise<string> {
  const n = name.toLowerCase();
  try {
    if (n.endsWith('.pdf')) {
      const pdf = await getDocumentProxy(new Uint8Array(buf));
      // 分页解析并保留页码标记（供 deep research 标注「BP p.N」引用）
      const { text } = await extractText(pdf, { mergePages: false });
      const pages = Array.isArray(text) ? text : [String(text)];
      return pages
        .map((t, i) => `# 第 ${i + 1} 页\n${String(t).trim()}`)
        .filter((p) => p.replace(/^# 第 \d+ 页\s*/, '').trim())
        .join('\n\n')
        .trim();
    }
    if (n.endsWith('.pptx')) {
      return await parsePptx(buf);
    }
    if (n.endsWith('.xlsx') || n.endsWith('.xls') || n.endsWith('.csv')) {
      const wb = XLSX.read(buf, { type: 'buffer' });
      // 每个 sheet 加结构化表头（名称 + 行列规模），让 LLM 知道表的量级与结构，
      // 便于财务表这类结构化数据被正确理解与检索（P2）。
      return wb.SheetNames.map((s) => {
        const ws = wb.Sheets[s];
        const ref = ws['!ref'];
        const dim = ref ? XLSX.utils.decode_range(ref) : null;
        const rows = dim ? dim.e.r - dim.s.r + 1 : 0;
        const cols = dim ? dim.e.c - dim.s.c + 1 : 0;
        const csv = XLSX.utils.sheet_to_csv(ws);
        return `# 工作表：${s}（${rows} 行 × ${cols} 列）\n${csv}`;
      }).join('\n\n').trim();
    }
    if (n.endsWith('.docx')) return (await mammoth.extractRawText({ buffer: buf })).value.trim();
    if (n.endsWith('.doc')) {
      const doc = await new WordExtractor().extract(buf);
      return doc.getBody().trim();
    }
    if (n.endsWith('.txt') || n.endsWith('.md')) return buf.toString('utf-8').trim();
  } catch {
    return '';
  }
  return ''; // 旧版 .ppt（二进制）/ 音频 / 图片等暂不解析
}
