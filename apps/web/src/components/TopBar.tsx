import { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Search,
  Plus,
  Moon,
  Sun,
  ChevronDown,
  Settings,
  LogOut,
  BookOpen,
  BookText,
  Languages,
} from 'lucide-react';
import { useUiStore } from '@/store/uiStore';
import { useAppStore } from '@/store/appStore';
import { userAvatar } from '@/lib/avatar';
import { useT } from '@/i18n';

/** 用户手册：独立部署的静态站点，更新升级不依赖本 App 发版。绑定域名后改 VITE_GUIDE_URL 即可。 */
const GUIDE_URL = import.meta.env.VITE_GUIDE_URL || 'https://app.ainvestor.cn/guide/';

export function TopBar() {
  const t = useT();
  const search = useUiStore((s) => s.search);
  const setSearch = useUiStore((s) => s.setSearch);
  const openNewProject = useUiStore((s) => s.openNewProject);
  const theme = useUiStore((s) => s.theme);
  const toggleTheme = useUiStore((s) => s.toggleTheme);
  const locale = useUiStore((s) => s.locale);
  const toggleLocale = useUiStore((s) => s.toggleLocale);
  const user = useAppStore((s) => s.user);
  const logout = useAppStore((s) => s.logout);
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <header className="ios26-topbar relative z-50 mx-3 mt-3 flex h-[54px] flex-shrink-0 items-center justify-between rounded-[14px] px-4">
      {/* 左：Logo */}
      <button onClick={() => navigate('/projects')} className="flex items-center gap-2 text-slate-950">
        <img src="/logo-light.svg" alt="AInvestor" className="h-7 w-7 object-contain dark:hidden" />
        <img src="/logo-dark.svg" alt="" aria-hidden className="hidden h-7 w-7 object-contain dark:block" />
        <span className="text-lg font-black tracking-normal">AInvestor</span>
      </button>

      {/* 中：搜索 */}
      <div className="ios26-input mx-4 hidden max-w-md flex-1 items-center rounded-[8px] px-3 md:flex">
        <Search size={15} className="text-neutral-400" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t('topbar.searchPlaceholder')}
          className="w-full bg-transparent px-2.5 py-1.5 text-sm font-medium text-neutral-900 outline-none placeholder:text-neutral-400"
        />
      </div>

      {/* 右：操作 */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => navigate('/knowledge')}
          title={t('topbar.kbTitle')}
          className="ios26-icon-button flex items-center gap-1.5 rounded-[8px] px-2.5 py-1.5 text-xs font-bold text-neutral-600"
        >
          <BookOpen size={16} />
          <span className="hidden sm:inline">{t('topbar.kb')}</span>
        </button>
        <a
          href={GUIDE_URL}
          target="_blank"
          rel="noopener noreferrer"
          title={t('topbar.guideTitle')}
          className="ios26-icon-button flex items-center gap-1.5 rounded-[8px] px-2.5 py-1.5 text-xs font-bold text-neutral-600"
        >
          <BookText size={16} />
          <span className="hidden sm:inline">{t('topbar.guide')}</span>
        </a>
        <button
          type="button"
          title={t('topbar.langTitle')}
          aria-label={t('topbar.langTitle')}
          onClick={toggleLocale}
          className="ios26-icon-button flex items-center gap-1 rounded-[8px] px-2 py-1.5 text-xs font-bold text-neutral-600"
        >
          <Languages size={16} />
          <span>{locale === 'en' ? '中' : 'EN'}</span>
        </button>
        <button
          type="button"
          title={theme === 'dark' ? t('topbar.toLight') : t('topbar.toDark')}
          aria-label={theme === 'dark' ? t('topbar.toLight') : t('topbar.toDark')}
          aria-pressed={theme === 'dark'}
          onClick={toggleTheme}
          className="ios26-icon-button rounded-[8px] p-1.5 text-neutral-600"
        >
          {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
        </button>
        <button
          onClick={openNewProject}
          className="ios26-primary flex h-9 items-center gap-1.5 rounded-[8px] px-3 text-xs font-bold transition-colors"
        >
          <Plus size={15} strokeWidth={2.5} />
          <span className="hidden whitespace-nowrap sm:inline">{t('topbar.uploadBp')}</span>
        </button>

        {/* 头像 + 菜单 */}
        <div className="relative" ref={menuRef}>
          <button
            onClick={() => setMenuOpen((v) => !v)}
            className="ios26-icon-button flex items-center gap-1 rounded-[10px] p-0.5"
          >
            <img
              src={userAvatar(user?.avatar)}
              className="h-8 w-8 rounded-full border border-black/10 bg-white object-cover"
            />
            <ChevronDown size={14} className="text-neutral-500" />
          </button>
          {menuOpen && (
            <div className="ios26-menu absolute right-0 top-full z-50 mt-2 w-44 overflow-hidden rounded-[10px] py-1">
              <div className="border-b border-black/5 px-3 py-2">
                <p className="truncate text-sm font-bold text-neutral-900">{user?.name}</p>
                <p className="truncate text-[11px] text-neutral-400">{user?.email}</p>
              </div>
              <button
                onClick={() => {
                  setMenuOpen(false);
                  navigate('/settings');
                }}
                className="flex w-full items-center gap-2.5 px-3 py-2 text-sm font-medium text-neutral-700 hover:bg-black/[0.04]"
              >
                <Settings size={15} /> {t('common.settings')}
              </button>
              <button
                onClick={handleLogout}
                className="flex w-full items-center gap-2.5 px-3 py-2 text-sm text-red-500 hover:bg-red-50"
              >
                <LogOut size={15} /> {t('common.logout')}
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
