import { createBrowserRouter, Navigate, Outlet } from 'react-router-dom';
import { useAppStore } from '@/store/appStore';
import { TopBarLayout } from '@/components/TopBarLayout';
import { LoginPage } from '@/pages/Login/LoginPage';
import { DashboardPage } from '@/pages/Dashboard/DashboardPage';
import { WorkstationPage } from '@/pages/Workstation/WorkstationPage';
import { SettingsPage } from '@/pages/Settings/SettingsPage';
import { KnowledgePage } from '@/pages/Knowledge/KnowledgePage';

function RequireAuth() {
  const user = useAppStore((s) => s.user);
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
