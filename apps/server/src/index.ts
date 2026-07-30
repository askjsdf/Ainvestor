import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { and, eq, isNull } from 'drizzle-orm';
import { config } from './config';
import { bootstrapDb, db, schema } from './db';
import authRoutes from './http/auth.routes';
import projectRoutes from './http/projects.routes';
import runRoutes from './http/runs.routes';
import commandRoutes from './http/commands.routes';
import settingsRoutes from './http/settings.routes';
import kbRoutes from './http/kb.routes';
import adminRoutes from './http/admin.routes';
import analyticsRoutes from './http/analytics.routes';
import { reloadModel } from './runtime/orchestrator';
import { attachWs } from './ws/gateway';

// ─── 启动安全校验（生产环境）──────────────────────────────────────────────
if (config.isProd) {
  if (config.jwtSecret === 'dev-secret-change-me') {
    console.error('[FATAL] 生产环境必须设置 JWT_SECRET 环境变量（强随机值）。已拒绝启动。');
    process.exit(1);
  }
  if (config.corsOrigins.length === 0) {
    console.warn('[WARN] 生产环境未设置 CORS_ORIGINS，将仅允许 CORS_ORIGIN；建议显式配置前端域名白名单。');
  }
}

// ─── 全局异常兜底（防止异步异常拖垮进程）──────────────────────────────────
process.on('unhandledRejection', (reason) => {
  console.error('[unhandledRejection]', reason);
});
process.on('uncaughtException', (err) => {
  console.error('[uncaughtException]', err);
});

const app = new Hono();

// 生产：仅白名单域名；开发：放行 localhost 任意端口
const prodOrigins = new Set([config.corsOrigin, ...config.corsOrigins]);
app.use(
  '*',
  cors({
    origin: (origin) => {
      if (!origin) return config.corsOrigin;
      if (config.isProd) return prodOrigins.has(origin) ? origin : '';
      // 开发环境：白名单 + 任意 localhost 端口
      if (prodOrigins.has(origin)) return origin;
      if (/^https?:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)) return origin;
      return config.corsOrigin;
    },
    credentials: true,
  }),
);

app.get('/health', (c) => c.json({ ok: true, ts: Date.now() }));

// 运营后台页面（单文件 HTML，同源托管；每次读取便于迭代）
const ADMIN_HTML_PATH = fileURLToPath(new URL('../admin.html', import.meta.url));
app.get('/admin', (c) => {
  try {
    return c.html(readFileSync(ADMIN_HTML_PATH, 'utf8'));
  } catch {
    return c.text('admin.html not found', 500);
  }
});

// 具体前缀的路由必须在广义 '/api' 之前挂载，否则会被 commandRoutes 的 '*' requireAuth 中间件抢先拦截。
// （admin 走 X-Admin-Token 而非 Bearer；settings/kb 也不应被积分闸拦截。）
app.route('/api/auth', authRoutes);
app.route('/api/admin', adminRoutes);
app.route('/api/analytics', analyticsRoutes);
app.route('/api/settings', settingsRoutes);
app.route('/api/kb', kbRoutes);
app.route('/api', projectRoutes);
app.route('/api', runRoutes);
app.route('/api', commandRoutes);

function pickString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

async function bootstrapModelConfig() {
  const [org] = await db.select({ id: schema.organizations.id }).from(schema.organizations).limit(1);
  if (!org) return;
  const [cfg] = await db
    .select()
    .from(schema.agentConfigs)
    .where(and(eq(schema.agentConfigs.orgId, org.id), isNull(schema.agentConfigs.agentId)))
    .limit(1);
  if (!cfg) return;

  const settings = (cfg.settings ?? {}) as Record<string, unknown>;
  const baseURL = pickString(settings.baseUrl ?? settings.baseURL) || config.llm.baseURL;
  reloadModel({
    provider: cfg.provider,
    model: cfg.model,
    apiKey: pickString(settings.apiKey),
    baseURL,
  });
}

async function main() {
  await bootstrapDb();
  await bootstrapModelConfig();
  const server = serve({ fetch: app.fetch, port: config.port }, (info) => {
    // eslint-disable-next-line no-console
    console.log(`[ainvestor-server] ready on http://localhost:${info.port}`);
  });
  attachWs(server as unknown as import('node:http').Server);
  // 外部依赖余额/健康定期探测（运维看板数据源）
  const { startOpsProbe } = await import('./runtime/opsProbe');
  startOpsProbe();
}

void main();
