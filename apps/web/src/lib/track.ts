/**
 * 前端行为埋点：仅记 UI 意图类（页面浏览/Tab 切换/看报告/进知识库/预览）。
 * 缓冲 + 批量上报（满 8 条或 4s 或页面隐藏时 flush），fire-and-forget，绝不影响用户。
 * 业务动作（发消息/发起分析/导出等）以服务端埋点为准，前端不重复记。
 */
import { client } from '@/services';

const SID_KEY = 'ainv_sid';
function sessionId(): string {
  try {
    let s = sessionStorage.getItem(SID_KEY);
    if (!s) { s = Math.random().toString(36).slice(2) + Date.now().toString(36); sessionStorage.setItem(SID_KEY, s); }
    return s;
  } catch { return 'nosession'; }
}

type Ev = { event: string; projectId?: string; sessionId?: string; props?: Record<string, unknown> };
let buf: Ev[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;

function flush() {
  if (timer) { clearTimeout(timer); timer = null; }
  if (!buf.length) return;
  const events = buf;
  buf = [];
  void client.sendAnalytics(events);
}

export function track(event: string, props?: Record<string, unknown>): void {
  const projectId = typeof props?.projectId === 'string' ? props.projectId : undefined;
  buf.push({ event, projectId, sessionId: sessionId(), props });
  if (buf.length >= 8) flush();
  else { if (timer) clearTimeout(timer); timer = setTimeout(flush, 4000); }
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
  window.addEventListener('pagehide', flush);
}
