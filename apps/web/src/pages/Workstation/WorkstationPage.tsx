import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Circle,
  Building2,
  MessagesSquare,
  LayoutDashboard,
  MoreVertical,
  Loader2,
  Moon,
  PanelLeftOpen,
  PanelRightOpen,
  Sun,
  PencilLine,
  Trash2,
} from 'lucide-react';
import type { Report } from '@ainvestor/shared';
import { useWorkstationStore } from '@/store/workstationStore';
import { useUiStore } from '@/store/uiStore';
import { useProjectsStore } from '@/store/projectsStore';
import { SourcesPanel } from './SourcesPanel';
import { AnalysisStage } from './AnalysisStage';
import { StudioPanel } from './StudioPanel';

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function WorkstationPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const navigate = useNavigate();
  const enter = useWorkstationStore((s) => s.enter);
  const leave = useWorkstationStore((s) => s.leave);
  const project = useWorkstationStore((s) => s.project);
  const loading = useWorkstationStore((s) => s.loading);
  const run = useWorkstationStore((s) => s.run);
  const researchPhase = useWorkstationStore((s) => s.research.phase);
  const theme = useUiStore((s) => s.theme);
  const toggleTheme = useUiStore((s) => s.toggleTheme);
  const [openReport, setOpenReport] = useState<Report | null>(null);
  const [leftCollapsed, setLeftCollapsed] = useState(false);
  const [rightCollapsed, setRightCollapsed] = useState(false);
  const [leftWidth, setLeftWidth] = useState(256);
  const [rightWidth, setRightWidth] = useState(288);
  const [analysisMode, setAnalysisMode] = useState<'overview' | 'office' | 'chat'>('overview');
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const deleteProject = useProjectsStore((s) => s.delete);
  const renameProject = useWorkstationStore((s) => s.renameProject);

  useEffect(() => {
    if (projectId) void enter(projectId);
    return () => leave();
  }, [projectId, enter, leave]);

  // 深度研究启动 → 切到聊天视图，让用户在对话框里看到计划卡/调研过程
  useEffect(() => {
    if (researchPhase !== 'idle') setAnalysisMode('chat');
  }, [researchPhase]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  const startSidebarResize = (side: 'left' | 'right', event: ReactMouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = side === 'left' ? leftWidth : rightWidth;
    const previousCursor = document.body.style.cursor;
    const previousUserSelect = document.body.style.userSelect;

    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    const onMove = (moveEvent: globalThis.MouseEvent) => {
      const delta = moveEvent.clientX - startX;
      if (side === 'left') {
        setLeftWidth(clamp(startWidth + delta, 220, 420));
      } else {
        setRightWidth(clamp(startWidth - delta, 260, 460));
      }
    };

    const onUp = () => {
      document.body.style.cursor = previousCursor;
      document.body.style.userSelect = previousUserSelect;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  if (loading || !project) {
    return (
      <div className="ios26-shell flex h-full items-center justify-center text-neutral-400">
        <Loader2 className="animate-spin" />
      </div>
    );
  }

  const running = run?.status === 'running';
  const titleTags = [project.industry, project.financingRound]
    .map((v) => v?.trim())
    .filter(Boolean)
    .filter((v) => {
      const normalized = v.toLowerCase();
      return normalized !== 'post' && normalized !== 'create';
    });

  return (
    <div className="ios26-shell flex h-full flex-col overflow-hidden">
      {/* 顶栏 */}
      <header className="ios26-topbar mx-3 mt-3 flex items-center justify-between rounded-[14px] px-4 py-2.5">
        <div className="flex items-center gap-3">
          <button
            onClick={() => navigate('/projects')}
            className="ios26-icon-button rounded-[11px] p-1.5"
          >
            <ArrowLeft size={18} />
          </button>
          <div className="min-w-0">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <h1 className="min-w-0 text-[24px] font-black leading-tight text-black dark:text-white">{project.name}</h1>
              <div className="flex min-w-0 flex-wrap items-center gap-1">
                {titleTags.map((tag) => (
                  <span
                    key={tag}
                    className="ios26-chip inline-flex h-6 min-w-0 items-center rounded-[9px] px-2 py-0 text-[11px] font-bold"
                    title={tag}
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>

        {!openReport && (
          <div className="flex flex-1 justify-center px-4">
            <div className="ios26-segment flex gap-0.5 rounded-[13px] p-0.5">
              <button
                onClick={() => setAnalysisMode('overview')}
                className={`flex items-center gap-1.5 rounded-[10px] px-2.5 py-1.5 text-xs font-bold transition-all ${
                  analysisMode === 'overview'
                    ? 'ios26-segment-active'
                    : 'text-neutral-500 hover:text-neutral-900'
                }`}
              >
                <LayoutDashboard size={14} />
                总览
              </button>
              <button
                onClick={() => setAnalysisMode('office')}
                className={`flex items-center gap-1.5 rounded-[10px] px-2.5 py-1.5 text-xs font-bold transition-all ${
                  analysisMode === 'office'
                    ? 'ios26-segment-active'
                    : 'text-neutral-500 hover:text-neutral-900'
                }`}
              >
                <Building2 size={14} />
                办公室
              </button>
              <button
                onClick={() => setAnalysisMode('chat')}
                className={`flex items-center gap-1.5 rounded-[10px] px-2.5 py-1.5 text-xs font-bold transition-all ${
                  analysisMode === 'chat'
                    ? 'ios26-segment-active'
                    : 'text-neutral-500 hover:text-neutral-900'
                }`}
              >
                <MessagesSquare size={14} />
                聊天
              </button>
            </div>
          </div>
        )}

        <div className="flex items-center gap-2">
          {running ? (
            <span className="ios26-chip flex items-center gap-1.5 rounded-[12px] px-2.5 py-1 text-[11px] font-bold text-neutral-900">
              <Loader2 size={11} className="animate-spin" /> 分析进行中
            </span>
          ) : (
            <span className="ios26-chip flex items-center gap-1.5 rounded-[12px] px-2.5 py-1 text-[11px] font-bold text-neutral-900">
              <Circle size={8} className="fill-current" /> 团队就绪
            </span>
          )}
          <div className="ml-1 flex items-center gap-1 border-l border-black/10 pl-2">
            <button
              type="button"
              title={theme === 'dark' ? '切换亮色模式' : '切换暗色模式'}
              aria-label={theme === 'dark' ? '切换亮色模式' : '切换暗色模式'}
              aria-pressed={theme === 'dark'}
              onClick={toggleTheme}
              className="ios26-icon-button rounded-[11px] p-1.5"
            >
              {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
            </button>
            <div className="relative" ref={menuRef}>
              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                title="更多操作"
                aria-label="更多操作"
                aria-expanded={menuOpen}
                className="ios26-icon-button rounded-[11px] p-1.5"
              >
                <MoreVertical size={15} />
              </button>
              {menuOpen && (
                <div
                  className="ios26-menu fixed right-4 top-[72px] z-50 w-32 overflow-hidden rounded-[14px] py-1"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      const next = prompt('重命名项目', project.name)?.trim();
                      if (next && next !== project.name) void renameProject(next);
                    }}
                    className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs font-semibold text-neutral-700 hover:bg-black/[0.04]"
                  >
                    <PencilLine size={14} className="text-neutral-400" />
                    重命名
                  </button>
                  <div className="my-1 border-t border-black/5" />
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      if (confirm(`确定要删除项目 ${project.name} 吗？此操作不可恢复。`)) {
                        void deleteProject(project.id).then(() => navigate('/projects'));
                      }
                    }}
                    className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs font-semibold text-red-500 hover:bg-red-50"
                  >
                    <Trash2 size={14} />
                    删除
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* 三栏 */}
      <div className="flex flex-1 gap-3 overflow-hidden p-3">
        {leftCollapsed ? (
          <div className="flex h-full flex-shrink-0 items-start">
            <button
              type="button"
              onClick={() => setLeftCollapsed(false)}
              title="展开左侧栏"
              aria-label="展开左侧栏"
              className="ios26-sidebar flex h-10 w-10 items-center justify-center rounded-[14px] text-neutral-500 transition-colors hover:text-black"
            >
              <PanelLeftOpen size={18} />
            </button>
          </div>
        ) : (
          <div className="relative h-full flex-shrink-0" style={{ width: leftWidth }}>
            <SourcesPanel
              onCollapse={() => setLeftCollapsed(true)}
              onOpenConversation={() => setAnalysisMode('chat')}
            />
            <button
              type="button"
              onMouseDown={(event) => startSidebarResize('left', event)}
              title="拖动调整左侧栏宽度"
              aria-label="拖动调整左侧栏宽度"
              className="absolute -right-2 top-8 z-20 h-[calc(100%-4rem)] w-4 cursor-col-resize"
            />
          </div>
        )}
        <AnalysisStage
          openReport={openReport}
          onCloseReport={() => setOpenReport(null)}
          onOpenReport={setOpenReport}
          mode={analysisMode}
          onModeChange={setAnalysisMode}
        />
        {rightCollapsed ? (
          <div className="flex h-full flex-shrink-0 items-start">
            <button
              type="button"
              onClick={() => setRightCollapsed(false)}
              title="展开右侧栏"
              aria-label="展开右侧栏"
              className="ios26-sidebar flex h-10 w-10 items-center justify-center rounded-[14px] text-neutral-500 transition-colors hover:text-black"
            >
              <PanelRightOpen size={18} />
            </button>
          </div>
        ) : (
          <div className="relative h-full flex-shrink-0" style={{ width: rightWidth }}>
            <button
              type="button"
              onMouseDown={(event) => startSidebarResize('right', event)}
              title="拖动调整右侧栏宽度"
              aria-label="拖动调整右侧栏宽度"
              className="absolute -left-2 top-8 z-20 h-[calc(100%-4rem)] w-4 cursor-col-resize"
            />
            <StudioPanel onOpenReport={setOpenReport} onCollapse={() => setRightCollapsed(true)} />
          </div>
        )}
      </div>
    </div>
  );
}
