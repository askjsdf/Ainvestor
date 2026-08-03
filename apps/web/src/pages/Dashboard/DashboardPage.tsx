import { useEffect, useMemo, useState } from 'react';
import { Loader2, FolderKanban, AlertCircle, RefreshCw } from 'lucide-react';
import { useProjectsStore } from '@/store/projectsStore';
import { useUiStore } from '@/store/uiStore';
import { useAppStore } from '@/store/appStore';
import { ProjectCard } from './ProjectCard';
import { NewProjectModal } from './NewProjectModal';
import { useT } from '@/i18n';

type Filter = 'all' | 'mine' | 'archived';

export function DashboardPage() {
  const t = useT();
  const { projects, loading, error, load } = useProjectsStore();
  const user = useAppStore((s) => s.user);
  const search = useUiStore((s) => s.search);
  const newProjectOpen = useUiStore((s) => s.newProjectOpen);
  const closeNewProject = useUiStore((s) => s.closeNewProject);
  const [filter, setFilter] = useState<Filter>('all');

  useEffect(() => {
    void load();
  }, [load]);

  const mineKey = user?.name?.split(' ')[0] ?? '';

  const counts = useMemo(
    () => ({
      all: projects.length,
      mine: projects.filter((p) => mineKey && p.owner.includes(mineKey)).length,
      archived: projects.filter((p) => p.stage === 'archived').length,
    }),
    [projects, mineKey],
  );

  const filtered = useMemo(() => {
    let list = projects;
    if (filter === 'mine') list = list.filter((p) => mineKey && p.owner.includes(mineKey));
    if (filter === 'archived') list = list.filter((p) => p.stage === 'archived');
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter(
        (p) => p.name.toLowerCase().includes(q) || p.industry.toLowerCase().includes(q),
      );
    }
    return list;
  }, [projects, filter, search, mineKey]);

  const tabs: { id: Filter; label: string; count: number }[] = [
    { id: 'all', label: t('dashboard.tabAll'), count: counts.all },
    { id: 'mine', label: t('dashboard.tabMine'), count: counts.mine },
  ];

  return (
    <div className="h-full overflow-y-auto custom-scrollbar">
      <div className="mx-auto max-w-6xl px-5 py-5">
        {/* 标题 + 分段筛选 */}
        <div className="mb-7 flex items-end justify-between">
          <h1 className="flex items-center gap-2 text-[26px] font-black text-black">
            {t('dashboard.title')}
          </h1>
          <div className="ios26-segment flex items-center gap-1 rounded-[14px] p-1">
            {tabs.map((t) => (
              <button
                key={t.id}
                onClick={() => setFilter(t.id)}
                className={`flex items-center gap-1.5 rounded-[10px] px-3 py-1.5 text-xs font-bold transition-all ${
                  filter === t.id ? 'ios26-segment-active' : 'text-neutral-500 hover:text-neutral-900'
                }`}
              >
                {t.label}
                <span className={`text-[11px] ${filter === t.id ? 'text-neutral-900' : 'text-neutral-400'}`}>
                  {t.count}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* 项目网格 */}
        {loading ? (
          <div className="flex h-64 items-center justify-center text-neutral-400">
            <Loader2 className="animate-spin" />
          </div>
        ) : error ? (
          <div className="ios26-card-subtle flex h-64 flex-col items-center justify-center rounded-[14px] border-dashed text-center">
            <AlertCircle size={32} className="mb-3 text-rose-400" />
            <p className="text-sm font-semibold text-neutral-600">{error}</p>
            <button
              type="button"
              onClick={() => void load()}
              className="ios26-primary mt-4 inline-flex items-center gap-1.5 rounded-[14px] px-3.5 py-2 text-xs font-bold"
            >
              <RefreshCw size={14} />
              {t('dashboard.reload')}
            </button>
          </div>
        ) : filtered.length === 0 ? (
          <div className="ios26-card-subtle flex h-64 flex-col items-center justify-center rounded-[14px] border-dashed text-neutral-400">
            <FolderKanban size={32} className="mb-3" />
            <p className="text-sm">{t('dashboard.empty')}</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {filtered.map((p) => (
              <ProjectCard key={p.id} project={p} />
            ))}
          </div>
        )}
      </div>

      {newProjectOpen && <NewProjectModal onClose={closeNewProject} />}
    </div>
  );
}
