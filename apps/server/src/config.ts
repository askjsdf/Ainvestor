const isProd = process.env.NODE_ENV === 'production';

export const config = {
  isProd,
  port: Number(process.env.PORT ?? 3001),
  jwtSecret: process.env.JWT_SECRET ?? 'dev-secret-change-me',
  accessTtl: process.env.ACCESS_TTL ?? '15m',
  refreshTtl: process.env.REFRESH_TTL ?? '7d',
  /** PGlite 数据目录；留空则用内存库（每次启动重置 + 重新 seed） */
  dataDir: process.env.DATA_DIR || undefined,
  /** 文件（上传/产出）落盘目录；默认与数据目录同级的 *-files；留空回退 ./blobs */
  filesDir: process.env.FILES_DIR || (process.env.DATA_DIR ? `${process.env.DATA_DIR}-files` : './blobs'),
  corsOrigin: process.env.CORS_ORIGIN ?? 'http://localhost:5273',
  /** 生产环境允许的前端域名白名单（逗号分隔，如 https://app.x.com,https://x.com） */
  corsOrigins: (process.env.CORS_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
  /** 上传文件大小上限（字节），默认 30MB */
  maxUploadBytes: Number(process.env.MAX_UPLOAD_BYTES ?? 30 * 1024 * 1024),
  /** 内测邀请码种子文件（一行一个码，启动时幂等导入）。相对路径基于 apps/server。 */
  inviteSeedFile: process.env.INVITE_SEED_FILE || './invite-codes.txt',
  /** 管理员账号（用于堵默认口令后门）：生产环境需显式设 ADMIN_PASSWORD 才会创建/重置管理员 */
  adminEmail: process.env.ADMIN_EMAIL || 'admin@ainvestor.ai',
  adminPassword: process.env.ADMIN_PASSWORD || '',
  // LLM（B3 起用；现在留空 → 走 MockRunner）
  llm: {
    provider: process.env.LLM_PROVIDER ?? 'mock',
    model: process.env.LLM_MODEL ?? 'mock',
    apiKey: process.env.LLM_API_KEY ?? '',
    baseURL: process.env.LLM_BASE_URL ?? '',
  },
  /**
   * 上下文注入预算（字符数）。质量优先、吃满模型窗口；按需用 env 调高。
   * 默认按 DeepSeek ~64K tokens 窗口保守配置（中文约 1~1.5 字/token，预留输出与人设开销）。
   * 确认模型窗口更大（如 128K）后，可把各项 env 调高。
   */
  ctx: {
    sourcesChars: Number(process.env.CTX_SOURCES_CHARS ?? 36000), // 上传资料全文注入上限
    reportsChars: Number(process.env.CTX_REPORTS_CHARS ?? 18000), // 已有报告全文注入上限
    historyChars: Number(process.env.CTX_HISTORY_CHARS ?? 14000), // 对话历史注入上限
    factCardChars: Number(process.env.CTX_FACTCARD_CHARS ?? 4000), // 项目档案卡上限（常驻）
  },
};
