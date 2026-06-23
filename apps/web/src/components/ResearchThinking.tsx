import { Globe } from 'lucide-react';
import type { ResearchThinkingBlock } from '@ainvestor/shared';

/** 取站点 favicon（Google s2 服务，覆盖率高） */
export function faviconUrl(site?: string, url?: string): string {
  let host = site;
  if (!host && url) {
    try { host = new URL(url).hostname; } catch { /* ignore */ }
  }
  return host ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64` : '';
}

function hostOf(site?: string, url?: string): string {
  if (site) return site.replace(/^www\./, '');
  try { return new URL(url ?? '').hostname.replace(/^www\./, ''); } catch { return ''; }
}

export interface SourceLike {
  title: string;
  url: string;
  site?: string;
}

/** 单个来源胶囊：favicon + 站点 + 标题（ChatGPT/Gemini 风格） */
export function SourceChip({ src }: { src: SourceLike }) {
  const fav = faviconUrl(src.site, src.url);
  const host = hostOf(src.site, src.url);
  return (
    <a
      href={src.url}
      target="_blank"
      rel="noopener"
      title={`${src.title}${host ? ` · ${host}` : ''}`}
      className="ios26-chip inline-flex max-w-[230px] items-center gap-1.5 rounded-[9px] px-2 py-1 text-[11px] no-underline transition-colors hover:bg-black/[0.05] dark:hover:bg-white/10"
    >
      {fav ? (
        <img src={fav} alt="" className="h-3.5 w-3.5 flex-shrink-0 rounded-[3px] bg-white object-contain" />
      ) : (
        <Globe size={12} className="flex-shrink-0 text-neutral-400" />
      )}
      {host && <span className="flex-shrink-0 text-neutral-400">{host}</span>}
      <span className="truncate font-medium text-[var(--ios26-text)]">{src.title}</span>
    </a>
  );
}

/** Gemini 式思考过程：每块 = ◆标题 + 叙事 + 来源胶囊网格 */
export function ThinkingBlocks({ blocks }: { blocks: ResearchThinkingBlock[] }) {
  if (!blocks.length) return null;
  return (
    <div className="space-y-4">
      {blocks.map((b, i) => (
        <div key={i} className="relative pl-4">
          <span className="absolute left-0 top-[5px] h-2 w-2 rotate-45 rounded-[1px] bg-[var(--ios26-text)]" />
          <div className="mb-1 text-[13px] font-black leading-snug text-[var(--ios26-text)]">{b.title}</div>
          {b.text && (
            <p className="whitespace-pre-wrap text-[12.5px] leading-relaxed text-neutral-600 dark:text-neutral-300">{b.text}</p>
          )}
          {b.sources.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {b.sources.map((s, j) => (
                <SourceChip key={j} src={s} />
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
