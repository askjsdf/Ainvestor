/**
 * 稳定性原语回归测试（稳定性方案 L3.1）。
 * 覆盖最易出错、且直接决定「不永久卡 / 能兜底」的两个原语：
 *   · anySignal —— 超时 + 中断信号合并（L0.2 的挡 hang 基石）
 *   · withFallback —— 主模型失败自动切备用；中止不误兜底（L2.1，7/25 事故的防线）
 * 运行：pnpm test （DATA_DIR='' → 内存库，不碰生产/本地数据目录）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anySignal } from '../src/lib';
import { withFallback } from '../src/analytics/modelCost';

const waitAbort = (s: AbortSignal) => new Promise<void>((r) => (s.aborted ? r() : s.addEventListener('abort', () => r(), { once: true })));

test('anySignal: 到点超时触发 abort', async () => {
  const t0 = Date.now();
  const s = anySignal([], 100);
  await waitAbort(s);
  const dt = Date.now() - t0;
  assert.equal(s.aborted, true);
  // 关键性质：确因超时而 abort（不是从不触发、也不是瞬间触发）。上界放宽以免冷启动/JIT 抖动误判。
  assert.ok(dt >= 80, `不应早于超时触发，实际 ${dt}ms`);
});

test('anySignal: 上游已中止 → 立即传播（不等超时）', () => {
  const up = new AbortController();
  up.abort(new Error('stop'));
  const s = anySignal([up.signal], 5000);
  assert.equal(s.aborted, true);
});

test('anySignal: 上游后续中止 → 及时传播', async () => {
  const up = new AbortController();
  const s = anySignal([up.signal], 5000);
  assert.equal(s.aborted, false);
  const t0 = Date.now();
  setTimeout(() => up.abort(new Error('later')), 60);
  await waitAbort(s);
  const dt = Date.now() - t0;
  assert.equal(s.aborted, true);
  assert.ok(dt < 1000, `应随上游及时中止，实际 ${dt}ms`);
});

test('anySignal: 未触发时不误 abort', async () => {
  const s = anySignal([new AbortController().signal], 5000);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(s.aborted, false);
});

// ---- withFallback ----
function fakeModel(id: string, behavior: 'ok' | 'throw'): any {
  return {
    specificationVersion: 'v1', provider: 'fake', modelId: id, defaultObjectGenerationMode: undefined,
    async doGenerate() {
      if (behavior === 'throw') throw new Error(`${id}-boom`);
      return { text: `hello-from-${id}`, finishReason: 'stop', usage: { promptTokens: 1, completionTokens: 1 }, rawCall: { rawPrompt: null, rawSettings: {} } };
    },
    async doStream() { throw new Error('unused'); },
  };
}
const params: any = { inputFormat: 'prompt', mode: { type: 'regular' }, prompt: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }] };

test('withFallback: 主成功 → 用主模型', async () => {
  const m = withFallback(fakeModel('primary', 'ok'), fakeModel('fallback', 'ok'))!;
  const r = await m.doGenerate(params);
  assert.equal(r.text, 'hello-from-primary');
});

test('withFallback: 主失败(非中止) → 切备用模型', async () => {
  const m = withFallback(fakeModel('primary', 'throw'), fakeModel('fallback', 'ok'))!;
  const r = await m.doGenerate(params);
  assert.equal(r.text, 'hello-from-fallback');
});

test('withFallback: signal 已中止 → 不切备用，原样抛出（7/25 类中止不烧备用额度）', async () => {
  const ac = new AbortController();
  ac.abort();
  const m = withFallback(fakeModel('primary', 'throw'), fakeModel('fallback', 'ok'))!;
  await assert.rejects(() => m.doGenerate({ ...params, abortSignal: ac.signal }), /primary-boom/);
});

test('withFallback: 无备用 → 返回主模型本身', () => {
  const m = withFallback(fakeModel('primary', 'ok'), null)!;
  assert.equal(m.modelId, 'primary');
});
