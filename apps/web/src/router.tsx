import { useEffect } from 'react';
import { createBrowserRouter, Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAppStore } from '@/store/appStore';
import { track } from '@/lib/track';
import { TopBarLayout } from '@/components/TopBarLayout';
import { LoginPage } from '@/pages/Login/LoginPage';
import { DashboardPage } from '@/pages/Dashboard/DashboardPage';
import { WorkstationPage } from '@/pages/Workstation/WorkstationPage';
import { SettingsPage } from '@/pages/Settings/SettingsPage';
import { KnowledgePage } from '@/pages/Knowledge/KnowledgePage';

function RequireAuth() {
  const user = useAppStore((s) => s.user);
  const loc = useLocation();
  // 页面浏览埋点（路由变化）：把 /projects/:id 归一化为 /projects/:id 以免高基数
  useEffect(() => {
    if (!user) return;
    const path = loc.pathname.replace(/\/projects\/[^/]+/, '/projects/:id');
    track('page.viewed', { path, projectId: loc.pathname.match(/\/projects\/([^/]+)/)?.[1] });
  }, [loc.pathname, user]);
  if (!user) return <Navigate to="/login" replace />;
  return <Outlet />;
}

export const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  {
    path: '/',
    element: <RequireAuth />,
    children: [
      { index: true, element: <Navigate to="/projects" replace /> },
      // 看板 / 设置：套顶栏外壳
      {
        element: <TopBarLayout />,
        children: [
          { path: 'projects', element: <DashboardPage /> },
          { path: 'knowledge', element: <KnowledgePage /> },
          { path: 'settings', element: <SettingsPage /> },
        ],
      },
      // 工作台：全屏，自带头部
      { path: 'projects/:projectId', element: <WorkstationPage /> },
    ],
  },
  { path: '*', element: <Navigate to="/" replace /> },
]);
