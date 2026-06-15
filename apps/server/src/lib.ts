import { nanoid } from 'nanoid';

export const uid = (prefix = '') => `${prefix}${nanoid(12)}`;

/** Date → 相对时间显示（前端 Project.updatedAt / Source.uploadedAt 是展示字符串） */
export function relativeTime(d: Date | string): string {
  const date = typeof d === 'string' ? new Date(d) : d;
  const diff = Date.now() - date.getTime();
  const min = Math.floor(diff / 60000);
  if (min < 1) return '刚刚';
  if (min < 60) return `${min} 分钟前`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} 小时前`;
  const day = Math.floor(hr / 24);
  return `${day} 天前`;
}
