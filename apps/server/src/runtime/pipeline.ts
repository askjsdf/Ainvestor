/**
 * 固定流程状态机（用户主导，单游标）。
 * - 状态只有一个：projects.currentStage（见 shared PIPELINE_STAGE_IDS）。
 * - 游标只能由用户「进入下一步」(advanceStage) 前进、「回到此阶段」(gotoStage) 后退；
 *   AI 永远不动游标 → 结构上无法跳阶段。
 * - 「必须跑完才能推进」：advanceStage 校验当前阶段已有产物。
 * - stageGateReason：拦截「执行非当前阶段的标准工作流」（防 AI/误操作提前跑后续阶段）。
 *   各阶段「是否有产物」全部从持久产物（overview / reports）推导 → 重启无关。
 */
import { and, eq } from 'drizzle-orm';
import {
  PIPELINE_STAGE_MAP,
  nextStageId,
  stageIndex,
  stageTitle,
  type AgentId,
} from '@ainvestor/shared';
import { db, schema } from '../db';
import { eventHub } from '../events/hub';
import { loadProjectRow } from './context';

const now = () => new Date().toISOString();

async function hasReadyReport(projectId: string, agentId: AgentId, kind: 'report' | 'memo'): Promise<boolean> {
  const rows = await db
    .select({ id: schema.reports.id })
    .from(schema.reports)
    .where(
      and(
        eq(schema.reports.projectId, projectId),
        eq(schema.reports.agentId, agentId),
        eq(schema.reports.kind, kind),
        eq(schema.reports.status, 'ready'),
        eq(schema.reports.isLatest, true),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

/** 某阶段是否已有产物（决定能否「进入下一步」）。全部从持久产物推导。 */
export async function stageHasArtifact(projectId: string, stage: string): Promise<boolean> {
  if (stage === 'background_check') {
    const p = await loadProjectRow(projectId);
    const st = p?.overview?.status;
    return st === 'ready' || st === 'partial';
  }
  const def = PIPELINE_STAGE_MAP[stage];
  if (!def?.agentId) return false;
  return hasReadyReport(projectId, def.agentId, def.kind ?? 'report');
}

/** 分阶段模式下放行的辅助文档工作流（非流程阶段，可随时生成） */
const AUX_WORKFLOWS = new Set(['gen_ppt', 'gen_interview']);

/**
 * 闸：能否在当前阶段执行某工作流。返回 null=放行；返回字符串=拦截理由（发系统消息）。
 * - 当前阶段本身：放行（走计划卡流程）。
 * - 辅助文档（gen_ppt / gen_interview）：放行。
 * - 其余（其它阶段 / full_analysis / 旧 due_diligence 等）：拦截。
 */
export function stageGateReason(workflowId: string, currentStage: string): string | null {
  if (workflowId === currentStage) return null;
  if (AUX_WORKFLOWS.has(workflowId)) return null;
  if (workflowId === 'full_analysis') {
    return '现在是分阶段推进模式，请用右侧固定流程逐步「开始 → 进入下一步」，暂不支持一键全流程。';
  }
  return `当前停留在「${stageTitle(currentStage)}」阶段，完成后点「进入下一步」逐步推进。`;
}

/** 用户「进入下一步」：游标前进一格（不自动开跑，下一阶段等用户点「开始」）。需当前阶段已有产物。 */
export async function advanceStage(projectId: string): Promise<boolean> {
  const p = await loadProjectRow(projectId);
  if (!p) return false;
  const cur = p.currentStage ?? 'background_check';
  const next = nextStageId(cur);
  if (!next) return false; // 已是最后一步
  if (!(await stageHasArtifact(projectId, cur))) return false; // 必须跑完才能推进
  await db.update(schema.projects).set({ currentStage: next, updatedAt: new Date() }).where(eq(schema.projects.id, projectId));
  await eventHub.emit({ type: 'stage.changed', projectId, currentStage: next, at: now() });
  return true;
}

/** 用户「回到此阶段」：游标后退到某更早阶段（后续阶段随之重新锁定）。 */
export async function gotoStage(projectId: string, target: string): Promise<boolean> {
  const p = await loadProjectRow(projectId);
  if (!p) return false;
  const cur = p.currentStage ?? 'background_check';
  const ti = stageIndex(target);
  const ci = stageIndex(cur);
  if (ti < 0 || ti >= ci) return false; // 仅允许回退到更早的阶段
  await db.update(schema.projects).set({ currentStage: target, updatedAt: new Date() }).where(eq(schema.projects.id, projectId));
  await eventHub.emit({ type: 'stage.changed', projectId, currentStage: target, at: now() });
  return true;
}
