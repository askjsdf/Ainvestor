import { create } from 'zustand';

type ThemeMode = 'light' | 'dark';
export type Locale = 'zh' | 'en';

const THEME_KEY = 'ainvestor.theme';
const LOCALE_KEY = 'ainvestor.locale';

function getInitialLocale(): Locale {
  if (typeof window === 'undefined') return 'zh';
  try {
    const saved = window.localStorage.getItem(LOCALE_KEY);
    if (saved === 'zh' || saved === 'en') return saved;
  } catch { /* storage 不可用时用默认 */ }
  return 'zh';
}

function applyLocale(locale: Locale) {
  if (typeof document !== 'undefined') document.documentElement.lang = locale === 'en' ? 'en' : 'zh-CN';
  try {
    window.localStorage.setItem(LOCALE_KEY, locale);
  } catch { /* 内存态仍可用 */ }
}

function getInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  const saved = readStoredTheme();
  return saved === 'dark' || saved === 'light' ? saved : 'light';
}

function readStoredTheme() {
  try {
    return window.localStorage.getItem(THEME_KEY);
  } catch {
    return null;
  }
}

function applyTheme(theme: ThemeMode) {
  if (typeof document === 'undefined') return;
  document.documentElement.classList.toggle('theme-dark', theme === 'dark');
  document.documentElement.style.colorScheme = theme;
  try {
    window.localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Theme state still works in memory when browser storage is unavailable.
  }
}

function commitTheme(theme: ThemeMode, commit: () => void) {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    commit();
    return;
  }

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!reduceMotion) document.documentElement.classList.add('theme-transitioning');

  applyTheme(theme);
  commit();

  if (!reduceMotion) {
    window.setTimeout(() => {
      document.documentElement.classList.remove('theme-transitioning');
    }, 420);
  }
}

const initialTheme = getInitialTheme();
applyTheme(initialTheme);
const initialLocale = getInitialLocale();
applyLocale(initialLocale);

interface UiState {
  /** 顶栏搜索框内容（驱动看板过滤） */
  search: string;
  setSearch: (v: string) => void;
  /** 全局亮色 / 暗色模式 */
  theme: ThemeMode;
  toggleTheme: () => void;
  /** 界面语言（Stage 1 静态 UI 英文化；动态报告内容归 Stage 2） */
  locale: Locale;
  setLocale: (l: Locale) => void;
  toggleLocale: () => void;
  /** 新建项目弹窗 */
  newProjectOpen: boolean;
  openNewProject: () => void;
  closeNewProject: () => void;
}

export const useUiStore = create<UiState>((set, get) => ({
  search: '',
  setSearch: (v) => set({ search: v }),
  theme: initialTheme,
  toggleTheme: () => {
    const next = get().theme === 'dark' ? 'light' : 'dark';
    commitTheme(next, () => set({ theme: next }));
  },
  locale: initialLocale,
  setLocale: (l) => { applyLocale(l); set({ locale: l }); },
  toggleLocale: () => { const next = get().locale === 'en' ? 'zh' : 'en'; applyLocale(next); set({ locale: next }); },
  newProjectOpen: false,
  openNewProject: () => set({ newProjectOpen: true }),
  closeNewProject: () => set({ newProjectOpen: false }),
}));
