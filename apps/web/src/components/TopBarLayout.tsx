import { Outlet } from 'react-router-dom';
import { TopBar } from './TopBar';

/** 顶栏外壳：用于看板 / 设置页（工作台是全屏，不套此外壳） */
export function TopBarLayout() {
  return (
    <div className="ios26-shell flex h-full flex-col">
      <TopBar />
      <div className="flex-1 overflow-hidden px-3 pb-3 pt-3">
        <Outlet />
      </div>
    </div>
  );
}
