/**
 * 账号级「赛道记忆」：新建项目时输入过的赛道，下次可直接选中；设置里可管理。
 */
import { eq } from 'drizzle-orm';
import { db, schema } from '../db';

const MAX = 60; // 最多记忆条数

/** 归一化：去空白、去空、按大小写不敏感去重（保留先出现的写法）、限量 */
function normalize(list: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of list) {
    const s = (raw ?? '').trim();
    if (!s) continue;
    const k = s.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(s);
    if (out.length >= MAX) break;
  }
  return out;
}

export async function getSectors(orgId: string): Promise<string[]> {
  const [org] = await db.select({ s: schema.organizations.sectors }).from(schema.organizations).where(eq(schema.organizations.id, orgId)).limit(1);
  return org?.s ?? [];
}

/** 覆盖保存（设置页管理用）；返回归一化后的结果 */
export async function setSectors(orgId: string, list: string[]): Promise<string[]> {
  const norm = normalize(list);
  await db.update(schema.organizations).set({ sectors: norm }).where(eq(schema.organizations.id, orgId));
  return norm;
}

/** 追加一个赛道（新建项目时调用；已存在则忽略） */
export async function addSector(orgId: string, name: string): Promise<void> {
  const n = (name ?? '').trim();
  if (!n) return;
  const cur = await getSectors(orgId);
  if (cur.some((s) => s.toLowerCase() === n.toLowerCase())) return;
  await setSectors(orgId, [...cur, n]);
}
