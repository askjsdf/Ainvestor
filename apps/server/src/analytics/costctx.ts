/**
 * 成本归因上下文：用 AsyncLocalStorage 在一次分析流程里携带 projectId，
 * 供模型包装层 / 搜索层把 token、搜索次数归到对应项目（再由项目 join 到账号）。
 * 入口处用 enterWith(projectId) 一行注入，无需包裹整个函数体。
 */
import { AsyncLocalStorage } from 'node:async_hooks';

export const costCtx = new AsyncLocalStorage<{ projectId?: string }>();

/** 在当前异步链上下文注入 projectId（enterWith：无需 run 包裹，descendants 自动继承） */
export function enterProjectCtx(projectId: string | undefined): void {
  if (projectId) costCtx.enterWith({ projectId });
}

export function currentProjectId(): string | undefined {
  return costCtx.getStore()?.projectId;
}
