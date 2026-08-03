import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FileText, CheckCircle2, Trash2, MoreVertical, PencilLine } from 'lucide-react';
import { normalizeStageId, type Project } from '@ainvestor/shared';
import { RadarChart } from '@/components/RadarChart';
import { userAvatar } from '@/lib/avatar';
import { useProjectsStore } from '@/store/projectsStore';
import { useT } from '@/i18n';

export function ProjectCard({ project }: { project: Project }) {
  const t = useT();
  const navigate = useNavigate();
  const deleteProject = useProjectsStore((s) => s.delete);
  const renameProject = useProjectsStore((s) => s.rename);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const stageLabel = t('stage.' + normalizeStageId(project.currentStage));
  const riskLabel = t('risk.' + project.riskLevel);
  const screeningScore = (project.aiConfidence / 10).toFixed(1);
  // 真初筛雷达：仅当存在且有非零评分时才渲染，否则显示空态
  const hasRadar = Array.isArray(project.radar) && project.radar.some((d) => (d?.score ?? 0) > 0);
  const tagClass =
    'ios26-chip inline-flex h-7 items-center gap-1.5 rounded-[10px] px-2.5 text-[11px] font-bold';
  const tagIconClass = 'text-neutral-400';

  useEffect(() => {
    const closeMenu = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener('mousedown', closeMenu);
    return () => document.removeEventListener('mousedown', closeMenu);
  }, []);

  const handleRename = (e: React.MouseEvent) => {
    e.stopPropagation();
    setMenuOpen(false);
    const next = prompt(t('project.renamePrompt'), project.name)?.trim();
    if (next && next !== project.name) void renameProject(project.id, next);
  };

  const handleDelete = (e: React.MouseEvent) => {
    e.stopPropagation();
    setMenuOpen(false);
    if (confirm(t('project.deleteConfirm', { name: project.name }))) {
      void deleteProject(project.id);
    }
  };

  return (
    <div
      onClick={() => navigate(`/projects/${project.id}`)}
      className={`ios26-card group relative flex cursor-pointer flex-col rounded-[14px] p-5 text-left transition-all hover:-translate-y-0.5 hover:border-black/20 ${
        menuOpen ? 'z-50' : ''
      }`}
    >
      <div className="flex gap-4">
        {/* 左：文字内容 */}
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
            <h3 className="min-w-0 text-[21px] font-black leading-tight text-black">{project.name}</h3>
            <span className="truncate text-sm font-medium text-neutral-400">
              {project.industry} · {project.financingRound}
            </span>
          </div>
          <div className="mt-3 flex items-end gap-2.5">
            <span className="text-[34px] font-black leading-none tracking-normal text-black">{screeningScore}</span>
            <span className="pb-[2px] text-lg font-bold leading-none text-neutral-400">/10</span>
            <span className="pb-[2px] text-base font-bold leading-none text-neutral-400">{t('project.aiScore')}</span>
          </div>
          <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-neutral-500">
            {project.description}
          </p>
        </div>

        {/* 右：雷达图（真初筛评分；尚无评分时显示空态） */}
        <div className="h-36 w-36 flex-shrink-0">
          {hasRadar ? (
            <RadarChart data={project.radar} showLabels={true} />
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-center text-neutral-300">
              <FileText size={20} />
              <span className="text-[10px] font-semibold leading-tight">{t('project.noScore')}</span>
            </div>
          )}
        </div>
      </div>

      {/* 底：状态标签 + 负责人 + 日期 + 更多菜单 */}
      <div className="mt-3 border-t border-black/5 pt-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className={tagClass}>{stageLabel}</span>
            <span className={tagClass}>{riskLabel}</span>
            <span className={tagClass}>
              <FileText size={12} className={tagIconClass} /> {t('project.sources', { n: project.sourceCount })}
            </span>
            <span className={tagClass}>
              <CheckCircle2 size={12} className={tagIconClass} /> {t('project.analyzed', { n: project.analyzedPercent })}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-2.5">
            <img
              src={userAvatar(project.owner)}
              className="h-5 w-5 rounded-full border border-black/10 bg-white object-cover"
            />
            <span className="text-xs font-medium text-neutral-500">{project.owner}</span>
            <span className="text-xs text-neutral-400">{project.updatedAt}</span>
            <div className="relative" ref={menuRef}>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setMenuOpen((v) => !v);
                }}
                className="ios26-icon-button rounded-[11px] p-1.5 transition-all"
                title={t('project.moreActions')}
                aria-label={t('project.moreActions')}
                aria-expanded={menuOpen}
              >
                <MoreVertical size={16} />
              </button>

              {menuOpen && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="ios26-menu absolute bottom-full right-0 z-40 mb-2 w-32 overflow-hidden rounded-[14px] py-1"
                >
                  <button
                    type="button"
                    onClick={handleRename}
                    className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs font-semibold text-neutral-700 hover:bg-black/[0.04]"
                  >
                    <PencilLine size={14} className="text-neutral-400" />
                    {t('project.rename')}
                  </button>
                  <div className="my-1 border-t border-black/5" />
                  <button
                    type="button"
                    onClick={handleDelete}
                    className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs font-semibold text-red-500 hover:bg-red-50"
                  >
                    <Trash2 size={14} />
                    {t('project.delete')}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
