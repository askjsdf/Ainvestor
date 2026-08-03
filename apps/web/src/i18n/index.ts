/**
 * 轻量 i18n（Stage 1 静态 UI 英文化）。
 * - 零依赖：locale 存 uiStore（切换即重渲染），词典 zh/en 扁平 key。
 * - t(key, vars) 取词条并插值 {var}；缺失回退中文、再回退 key（便于发现漏翻）。
 * - 仅覆盖静态界面文案；LLM 生成的动态内容（报告/聊天）归 Stage 2。
 * - 领域词表（角色名/阶段名/报告标题）暂放本词典；Stage 2 若做动态内容再上移到 packages/shared 共享。
 */
import { useUiStore, type Locale } from '@/store/uiStore';
import { zh } from './zh';
import { en } from './en';

export type { Locale };
const DICTS: Record<Locale, Record<string, string>> = { zh, en };

export function translate(locale: Locale, key: string, vars?: Record<string, string | number>): string {
  const dict = DICTS[locale] ?? DICTS.zh;
  let s = dict[key] ?? DICTS.zh[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
}

/** 组件内使用：随语言切换自动重渲染。用法 const t = useT(); t('topbar.kb') */
export function useT() {
  const locale = useUiStore((s) => s.locale);
  return (key: string, vars?: Record<string, string | number>) => translate(locale, key, vars);
}

/** 非组件(store/service)用:按当前 locale 取词(非响应式,适合一次性错误/初始文案)。 */
export function tl(key: string, vars?: Record<string, string | number>): string {
  return translate(useUiStore.getState().locale, key, vars);
}
