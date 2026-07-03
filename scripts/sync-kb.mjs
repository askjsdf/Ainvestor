/**
 * 从 Obsidian vault 导出同步全局知识库快照到 apps/server/assets/kb/AInvestor。
 * 用法：node scripts/sync-kb.mjs [vaultDir]
 *   vaultDir 默认指向仓库内的便携导出包。只取人读分类，跳过机器化/附件目录。
 */
import { cpSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_VAULT = path.join(root, 'docs/AInvestor_Obsidian_Portable_2026-06-14/Obsidian_Vault/AInvestor');
const vault = process.argv[2] ? path.resolve(process.argv[2]) : DEFAULT_VAULT;
const dst = path.join(root, 'apps/server/assets/kb/AInvestor');

// 纳入的人读分类（顺序即前端展示顺序）
const CATEGORIES = ['00_Dashboard', '01_Agents', '02_Institutions', '03_People', '04_Methodologies', '05_Sources'];

if (!existsSync(vault)) {
  console.error(`[sync-kb] vault 不存在：${vault}`);
  process.exit(1);
}

rmSync(dst, { recursive: true, force: true });
mkdirSync(dst, { recursive: true });
let count = 0;
for (const cat of CATEGORIES) {
  const from = path.join(vault, cat);
  if (!existsSync(from)) continue;
  cpSync(from, path.join(dst, cat), {
    recursive: true,
    filter: (src) => !src.endsWith('.DS_Store'),
  });
  count++;
}
console.log(`[sync-kb] 已同步 ${count} 个分类 → ${dst}`);
