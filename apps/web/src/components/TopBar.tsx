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
} from 'lucide-react';
import { useUiStore } from '@/store/uiStore';
import { useAppStore } from '@/store/appStore';
import { userAvatar } from '@/lib/avatar';

export function TopBar() {
  const search = useUiStore((s) => s.search);
  const setSearch = useUiStore((s) => s.setSearch);
  const openNewProject = useUiStore((s) => s.openNewProject);
  const theme = useUiStore((s) => s.theme);
  const toggleTheme = useUiStore((s) => s.toggleTheme);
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
        <svg width="28" height="28" viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M50 5L90 27.5V72.5L50 95L10 72.5V27.5L50 5Z" stroke="#D4AF37" strokeWidth="8" strokeLinejoin="round" fill="none"/>
          <path d="M50 15L82 33V67L50 85L18 67V33L50 15Z" stroke="currentColor" strokeWidth="6" strokeLinejoin="round" fill="none"/>
          <path d="M30 70L50 30L70 70" stroke="currentColor" strokeWidth="8" strokeLinecap="round"/>
        </svg>
        <span className="text-lg font-black tracking-normal">AInvestor</span>
      </button>

      {/* 中：搜索 */}
      <div className="ios26-input mx-4 hidden max-w-md flex-1 items-center rounded-[8px] px-3 md:flex">
        <Search size={15} className="text-neutral-400" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="搜索项目、行业、状态"
          className="w-full bg-transparent px-2.5 py-1.5 text-sm font-medium text-neutral-900 outline-none placeholder:text-neutral-400"
        />
      </div>

      {/* 右：操作 */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => navigate('/knowledge')}
          title="投研知识库"
          className="ios26-icon-button flex items-center gap-1.5 rounded-[8px] px-2.5 py-1.5 text-xs font-bold text-neutral-600"
        >
          <BookOpen size={16} />
          <span className="hidden sm:inline">知识库</span>
        </button>
        <button
          type="button"
          title={theme === 'dark' ? '切换亮色模式' : '切换暗色模式'}
          aria-label={theme === 'dark' ? '切换亮色模式' : '切换暗色模式'}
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
          <span className="hidden whitespace-nowrap sm:inline">上传项目BP</span>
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
                <Settings size={15} /> 设置
              </button>
              <button
                onClick={handleLogout}
                className="flex w-full items-center gap-2.5 px-3 py-2 text-sm text-red-500 hover:bg-red-50"
              >
                <LogOut size={15} /> 退出登录
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
