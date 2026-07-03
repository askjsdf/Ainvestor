/**
 * 积分计费（早期商用最简版）。
 * - 计费口径：每产出一份报告扣 5（在报告落库变 ready 的汇聚点扣，失败自然不扣）。
 * - 闸门：余额 < 5 时禁止一切动作（中间件）。允许轻度白嫖（发起前只查 ≥5，大动作可透支）。
 * - 明细：credit_ledger 流水，设置-积分展示。
 */
import { desc, eq } from 'drizzle-orm';
import { db, schema } from '../db';
import { uid } from '../lib';

export const REPORT_COST = 5;
export const MIN_ACTION = 5;

export async function getCredits(orgId: string): Promise<number> {
  const [org] = await db.select({ c: schema.organizations.credits }).from(schema.organizations).where(eq(schema.organizations.id, orgId)).limit(1);
  return org?.c ?? 0;
}

/** 余额是否足以发起动作（≥5） */
export async function hasCredits(orgId: string): Promise<boolean> {
  return (await getCredits(orgId)) >= MIN_ACTION;
}

/** 报告产出扣费：按 reportId 幂等（同一份只扣一次），失败/未落库不会走到这里 */
export async function chargeForReport(projectId: string, reportId: string, title: string): Promise<void> {
  const [dup] = await db.select({ id: schema.creditLedger.id }).from(schema.creditLedger).where(eq(schema.creditLedger.reportId, reportId)).limit(1);
  if (dup) return;
  const [proj] = await db.select({ orgId: schema.projects.orgId }).from(schema.projects).where(eq(schema.projects.id, projectId)).limit(1);
  if (!proj) return;
  const balance = await getCredits(proj.orgId);
  const balanceAfter = balance - REPORT_COST; // 允许透支为负（轻度白嫖）
  await db.update(schema.organizations).set({ credits: balanceAfter }).where(eq(schema.organizations.id, proj.orgId));
  await db.insert(schema.creditLedger).values({
    id: uid('cl_'), orgId: proj.orgId, delta: -REPORT_COST, reason: `report:${title}`.slice(0, 120),
    reportId, projectId, balanceAfter,
  });
}

/** 手动加分（充值 / 后台调用） */
export async function grantCredits(orgId: string, amount: number, reason = 'grant'): Promise<number> {
  const balance = await getCredits(orgId);
  const balanceAfter = balance + amount;
  await db.update(schema.organizations).set({ credits: balanceAfter }).where(eq(schema.organizations.id, orgId));
  await db.insert(schema.creditLedger).values({ id: uid('cl_'), orgId, delta: amount, reason, reportId: null, projectId: null, balanceAfter });
  return balanceAfter;
}

export async function getLedger(orgId: string, limit = 50) {
  return db
    .select()
    .from(schema.creditLedger)
    .where(eq(schema.creditLedger.orgId, orgId))
    .orderBy(desc(schema.creditLedger.createdAt))
    .limit(limit);
}
