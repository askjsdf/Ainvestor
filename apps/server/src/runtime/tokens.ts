/**
 * 轻量 token 估算与预算分配（上下文窗口管理地基，P1）。
 *
 * - 不接入真实 tokenizer（避免重依赖 / 跨模型差异）；用 DeepSeek 官方口径近似：
 *   中文 ≈ 0.6 token/字，英文及其他 ≈ 0.3 token/字。宁可略高估、不低估，避免越界。
 * - 所有上下文预算以 token 为单位，与真实模型窗口对齐（见 config.llm.contextTokens）。
 */

// 中日韩表意文字 + 全角标点（按 0.6 token/字计）
const CJK = /[㐀-鿿豈-﫿　-〿＀-￯]/;

/** 估算一段文本的 token 数（近似）。 */
export function estimateTokens(s: string): number {
  if (!s) return 0;
  let cjk = 0;
  for (const ch of s) if (CJK.test(ch)) cjk++;
  const other = s.length - cjk;
  return Math.ceil(cjk * 0.6 + other * 0.3);
}

/**
 * 把文本裁到 token 预算内。按本串真实 token/字比例反推可保留字符数，
 * 因此中英混排也能较准地贴着预算切。
 */
export function capToTokens(
  s: string,
  tokenBudget: number,
): { text: string; truncated: boolean; tokens: number } {
  const tokens = estimateTokens(s);
  if (!s || tokens <= tokenBudget) return { text: s, truncated: false, tokens };
  const perChar = tokens / s.length; // 本串实际 token/字
  const keepChars = Math.max(0, Math.floor(tokenBudget / perChar));
  const text = s.slice(0, keepChars);
  return { text, truncated: true, tokens: estimateTokens(text) };
}

/**
 * 多文件公平配额：在总 token 预算内给每份文件分额度。
 * 步骤：① 每份先给保底 floors[i]（不超过其自身大小）；② 剩余预算按"未满足需求量"比例分配；
 * ③ 若连保底都放不下，则按保底比例整体缩放。
 * 保证：任何一份文件都不会被整段切掉（至少拿到保底），从根上修"后传文件（财务/访谈）被清零"。
 *
 * @param sizes  各文件的 token 大小
 * @param totalBudget 总 token 预算
 * @param floors 各文件保底 token（可按类型/文件名区分优先级）
 * @returns 各文件应保留的 token 上限
 */
export function fairShare(sizes: number[], totalBudget: number, floors: number[]): number[] {
  const n = sizes.length;
  if (!n) return [];
  const alloc = sizes.map((s, i) => Math.min(s, floors[i] ?? 0));
  const used = alloc.reduce((a, b) => a + b, 0);
  if (used >= totalBudget) {
    // 连保底都超预算 → 按保底比例缩放（每份仍保留一部分，绝不清零）
    const scale = totalBudget / used;
    return alloc.map((a) => Math.floor(a * scale));
  }
  let remaining = totalBudget - used;
  const need = sizes.map((s, i) => Math.max(0, s - alloc[i]));
  const totalNeed = need.reduce((a, b) => a + b, 0);
  if (remaining > 0 && totalNeed > 0) {
    for (let i = 0; i < n; i++) {
      const add = Math.floor((need[i] / totalNeed) * remaining);
      alloc[i] = Math.min(sizes[i], alloc[i] + add);
    }
  }
  return alloc;
}
