/** 资料上传共享配置：支持解析的格式 + 批量过滤（资料区与新建项目卡片共用，保证一致） */

/** 支持解析的上传格式（用于 <input accept> 与拖拽过滤） */
export const ACCEPT_EXT = '.pdf,.pptx,.docx,.doc,.xlsx,.xls,.csv,.txt,.md';

/** 从一批文件里筛出支持的格式；skipped=被跳过的不支持文件数 */
export function filterAccepted(files: File[]): { ok: File[]; skipped: number } {
  const allowed = ACCEPT_EXT.split(',');
  const ok = files.filter((f) => allowed.some((ext) => f.name.toLowerCase().endsWith(ext)));
  return { ok, skipped: files.length - ok.length };
}
