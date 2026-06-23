/**
 * 图片型文件解析（GLM-4V 视觉转写）：图片版 PDF / 图片文件 / Figma 导出的图片型 PPT。
 * 产物仍是带「# 第 N 页」的纯文本，喂给下游（背景调查/deep research/BP 页码引用）零改动。
 * 无 GLM key 时优雅降级（图片型→failed，文本型不受影响）。
 */
import JSZip from 'jszip';
import { extractText, getDocumentProxy, renderPageAsImage } from 'unpdf';
import { config } from '../config';
import { parseFile } from './parser';

export function visionConfigured(): boolean {
  return !!config.vision.apiKey;
}

const IMG_RE = /\.(png|jpe?g|gif|webp|bmp)$/i;
const canvasImport = () => import('@napi-rs/canvas');

async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T, i: number) => Promise<R>): Promise<R[]> {
  const ret: R[] = new Array(items.length);
  let idx = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (idx < items.length) {
        const i = idx++;
        ret[i] = await fn(items[i], i);
      }
    }),
  );
  return ret;
}

const clean = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim();

/** 调 GLM-4V 转写一页图片（dataURL）。失败返回空串。 */
async function transcribePage(dataUrl: string): Promise<string> {
  const { apiKey, baseURL, model } = config.vision;
  const body = {
    model,
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: '这是一页投资 BP / 商业计划书 / 产品介绍的幻灯片。请逐条转写页面上的全部文字与关键数字，并简要说明图表/示意图表达的含义。用中文输出、条理清晰、不要遗漏数据，不要编造页面上没有的内容。' },
          { type: 'image_url', image_url: { url: dataUrl } },
        ],
      },
    ],
  };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 90_000);
  try {
    const res = await fetch(`${baseURL.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    if (!res.ok) {
      console.warn(`[vision] HTTP ${res.status}: ${(await res.text()).slice(0, 160)}`);
      return '';
    }
    const j: any = await res.json();
    return clean(j?.choices?.[0]?.message?.content);
  } catch (err) {
    console.warn('[vision] 调用失败:', String(err).slice(0, 120));
    return '';
  } finally {
    clearTimeout(timer);
  }
}

/** 并发转写多页 dataURL，拼成带页码标记的文本。pageNums 与 dataUrls 等长，决定「第 N 页」编号。 */
async function transcribeAll(dataUrls: string[], pageNums: number[]): Promise<string> {
  const texts = await mapLimit(dataUrls, config.vision.concurrency, (u) => transcribePage(u));
  const parts: string[] = [];
  texts.forEach((t, i) => { if (t) parts.push(`# 第 ${pageNums[i]} 页\n${t}`); });
  // eslint-disable-next-line no-console
  console.log(`[vision] 转写 ${dataUrls.length} 页 → ${parts.length} 页有内容`);
  return parts.join('\n\n').trim();
}

function imageBufToDataUrl(buf: Buffer, name: string): string {
  const ext = (name.toLowerCase().match(IMG_RE)?.[1] || 'png').replace('jpg', 'jpeg');
  return `data:image/${ext};base64,${buf.toString('base64')}`;
}

interface Ingested { text: string; status: 'parsed' | 'failed' | 'unsupported' }

/** 图片版 PDF：逐页判断——有文字层的页用文字，图片页用视觉（混合，省调用）。 */
async function ingestPdf(buf: Buffer): Promise<Ingested> {
  const data = new Uint8Array(buf);
  let pages: string[] = [];
  try {
    const pdf = await getDocumentProxy(data.slice());
    const { text } = await extractText(pdf, { mergePages: false });
    pages = (Array.isArray(text) ? text : [String(text)]).map((t) => String(t));
  } catch {
    pages = [];
  }
  const needVision = pages.map((t) => clean(t).length < config.vision.minCharsPerPage);
  const anyVision = needVision.some(Boolean);

  // 全有文字层，或没视觉能力 → 直接用文字（带页码）
  if (!anyVision || !visionConfigured()) {
    const joined = pages
      .map((t, i) => `# 第 ${i + 1} 页\n${clean(t)}`)
      .filter((p) => clean(p.replace(/^#.*$/m, '')))
      .join('\n\n')
      .trim();
    return { text: joined, status: joined ? 'parsed' : 'failed' };
  }

  // 混合：图片页渲染走视觉（最多 maxPages 页），文字页直接用文字
  const visionPageNums: number[] = [];
  needVision.forEach((v, i) => { if (v && visionPageNums.length < config.vision.maxPages) visionPageNums.push(i + 1); });
  const dataUrls = await mapLimit(visionPageNums, config.vision.concurrency, async (pn) => {
    try {
      return (await renderPageAsImage(data.slice(), pn, { scale: 2, toDataURL: true, canvasImport })) as string;
    } catch (err) {
      console.warn(`[vision] 渲染第${pn}页失败:`, String(err).slice(0, 100));
      return '';
    }
  });
  const visionTextByPage = new Map<number, string>();
  const okUrls: string[] = [];
  const okNums: number[] = [];
  dataUrls.forEach((u, i) => { if (u) { okUrls.push(u); okNums.push(visionPageNums[i]); } });
  const transcribed = await mapLimit(okUrls, config.vision.concurrency, (u) => transcribePage(u));
  transcribed.forEach((t, i) => { if (t) visionTextByPage.set(okNums[i], t); });

  // 逐页组装：视觉页优先视觉文本，否则文字层
  const out: string[] = [];
  pages.forEach((t, i) => {
    const pn = i + 1;
    const content = visionTextByPage.get(pn) || clean(t);
    if (content) out.push(`# 第 ${pn} 页\n${content}`);
  });
  const text = out.join('\n\n').trim();
  // eslint-disable-next-line no-console
  console.log(`[vision] PDF ${pages.length} 页：视觉 ${visionTextByPage.size} 页 / 文字 ${pages.length - visionTextByPage.size} 页`);
  return { text, status: text ? 'parsed' : 'failed' };
}

/** Figma 导出的图片型 PPTX：先试文字层，文字过少则抽内嵌整页图走视觉。 */
async function ingestPptx(buf: Buffer, name: string): Promise<Ingested> {
  const textLayer = await parseFile(buf, name).catch(() => '');
  if (clean(textLayer).length >= config.vision.minCharsPerPage * 2 || !visionConfigured()) {
    return { text: textLayer, status: textLayer ? 'parsed' : 'failed' };
  }
  try {
    const zip = await JSZip.loadAsync(buf);
    const media = Object.keys(zip.files)
      .filter((p) => /^ppt\/media\/.+\.(png|jpe?g)$/i.test(p))
      .sort((a, b) => {
        const na = Number(a.match(/(\d+)\.\w+$/)?.[1] ?? 0);
        const nb = Number(b.match(/(\d+)\.\w+$/)?.[1] ?? 0);
        return na - nb;
      })
      .slice(0, config.vision.maxPages);
    if (!media.length) return { text: textLayer, status: textLayer ? 'parsed' : 'failed' };
    const dataUrls = await Promise.all(
      media.map(async (p) => {
        const b = await zip.files[p].async('nodebuffer');
        const ext = p.toLowerCase().endsWith('.png') ? 'png' : 'jpeg';
        return `data:image/${ext};base64,${b.toString('base64')}`;
      }),
    );
    const text = await transcribeAll(dataUrls, dataUrls.map((_, i) => i + 1));
    return { text, status: text ? 'parsed' : 'failed' };
  } catch (err) {
    console.warn('[vision] pptx 抽图失败:', String(err).slice(0, 120));
    return { text: textLayer, status: textLayer ? 'parsed' : 'failed' };
  }
}

/**
 * 统一入口：解析一个上传文件为文本（图片型走 GLM-4V，文本型走原解析器）。
 * 返回 { text, status }；不抛错。
 */
export async function ingestSource(buf: Buffer, name: string): Promise<Ingested> {
  const lower = name.toLowerCase();
  try {
    if (IMG_RE.test(lower)) {
      if (!visionConfigured()) return { text: '', status: 'unsupported' };
      const text = await transcribeAll([imageBufToDataUrl(buf, name)], [1]);
      return { text, status: text ? 'parsed' : 'failed' };
    }
    if (lower.endsWith('.pdf')) return await ingestPdf(buf);
    if (lower.endsWith('.pptx')) return await ingestPptx(buf, name);
    // 其余（docx/doc/xlsx/csv/txt/md）走纯文本
    const text = await parseFile(buf, name);
    const parseable = /\.(docx|doc|xlsx|xls|csv|txt|md)$/i.test(lower);
    return { text, status: text ? 'parsed' : parseable ? 'failed' : 'unsupported' };
  } catch (err) {
    console.warn('[vision] ingest 失败:', String(err).slice(0, 120));
    return { text: '', status: 'failed' };
  }
}
