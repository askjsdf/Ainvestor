/** 资料预览弹窗：直接在浏览器内预览上传的【源文件】（PDF/图片/文本原样渲染）。
 *  浏览器无法原生渲染的格式（如 docx/xlsx）则提示下载查看。 */
import { useEffect, useState } from 'react';
import { X, Download, Loader2, FileWarning } from 'lucide-react';
import type { Source } from '@ainvestor/shared';
import { client } from '@/services';
import { useT } from '@/i18n';

/** 浏览器可原生渲染的扩展名 */
function previewMode(name: string): 'pdf' | 'image' | 'text' | 'none' {
  const ext = name.toLowerCase().split('.').pop() ?? '';
  if (ext === 'pdf') return 'pdf';
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp'].includes(ext)) return 'image';
  if (['txt', 'md', 'csv', 'json', 'log'].includes(ext)) return 'text';
  return 'none';
}

export function SourcePreviewModal({ source, onClose }: { source: Source; onClose: () => void }) {
  const t = useT();
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const mode = previewMode(source.name);

  useEffect(() => {
    if (mode === 'none') {
      setLoading(false);
      return;
    }
    let revoke: string | null = null;
    let alive = true;
    setLoading(true);
    client
      .getSourceFileUrl(source.projectId, source.id)
      .then((r) => {
        if (!alive || !r) return;
        revoke = r.url;
        setUrl(r.url);
      })
      .catch(() => {})
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
      if (revoke) URL.revokeObjectURL(revoke);
    };
  }, [source.projectId, source.id, mode]);

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-6 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="ios26-card flex h-[85vh] w-full max-w-4xl flex-col overflow-hidden rounded-[18px]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-black/5 px-5 py-3 dark:border-white/10">
          <div className="min-w-0">
            <h2 className="truncate text-sm font-black text-[var(--ios26-text)]">{source.name}</h2>
            <p className="text-[11px] text-[var(--ios26-muted)]">{source.size} · {source.uploadedAt}</p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => client.downloadSource(source.projectId, source.id, source.name)}
              title={t('preview.downloadOriginal')}
              className="ios26-chip flex items-center gap-1 rounded-[10px] px-2 py-1.5 text-[11px] font-bold"
            >
              <Download size={13} /> {t('common.download')}
            </button>
            <button onClick={onClose} className="ios26-icon-button rounded-[10px] p-1.5" title={t('preview.close')}>
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="custom-scrollbar flex-1 overflow-auto bg-neutral-100 dark:bg-black/30">
          {loading ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 text-neutral-400">
              <Loader2 size={24} className="animate-spin" />
              <p className="text-sm">{t('preview.loading')}</p>
            </div>
          ) : mode === 'none' || !url ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 text-center text-neutral-400">
              <FileWarning size={28} />
              <p className="text-sm font-semibold">{t('preview.unsupported')}</p>
              <p className="text-xs">{t('preview.unsupportedHint')}</p>
              <button
                onClick={() => client.downloadSource(source.projectId, source.id, source.name)}
                className="ios26-primary mt-2 flex items-center gap-1.5 rounded-[11px] px-3 py-1.5 text-xs font-bold"
              >
                <Download size={13} /> {t('preview.downloadOriginal')}
              </button>
            </div>
          ) : mode === 'image' ? (
            <div className="flex h-full items-center justify-center p-4">
              <img src={url} alt={source.name} className="max-h-full max-w-full object-contain" />
            </div>
          ) : (
            // pdf / text 都用 iframe 让浏览器原生渲染源文件
            <iframe src={url} title={source.name} className="h-full w-full border-0 bg-white" />
          )}
        </div>
      </div>
    </div>
  );
}
