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
  // 视觉模型（图片型文件解析：图片版 PDF / 图片 / Figma 导出的 PPT）。GLM-4V（OpenAI 兼容）。
  vision: {
    apiKey: process.env.GLM_API_KEY ?? '',
    baseURL: process.env.GLM_BASE_URL ?? 'https://open.bigmodel.cn/api/paas/v4',
    model: process.env.GLM_VISION_MODEL ?? 'glm-4v-flash',
    maxPages: Number(process.env.VISION_MAX_PAGES ?? 40), // 单文件最多转写页数
    concurrency: Number(process.env.VISION_CONCURRENCY ?? 4), // 并发转写页数
    /** 文字层每页有效字数低于此值 → 判定该页为图片型、走视觉 */
    minCharsPerPage: Number(process.env.VISION_MIN_CHARS ?? 20),
  },
  // 外部搜索（项目总览/背景调查用；v1 博查 Bocha）。无 apiKey 时优雅降级为空结果。
  search: {
    provider: process.env.SEARCH_PROVIDER ?? 'bocha',
    apiKey: process.env.BOCHA_API_KEY ?? '',
    baseURL: process.env.BOCHA_BASE_URL ?? 'https://api.bochaai.com',
    maxPerModule: Number(process.env.SEARCH_MAX_PER_MODULE ?? 4),
  },
  // 微信搜一搜（wxrank）：与博查平行的第二搜索源（公众号文章）。无 apiKey 时优雅降级为空。
  // 计费 0.1 元/次（10 积分/次），余额独立；code=1000 积分不足会告警。仅 http 入口。
  wechat: {
    apiKey: process.env.WXRANK_API_KEY ?? process.env.WXRANK_KEY ?? '',
    baseURL: process.env.WXRANK_BASE_URL ?? 'http://data.wxrank.com',
    timeout: Number(process.env.WXRANK_TIMEOUT ?? 30000),
    // 余额低于此阈值（积分）时打印告警日志，提醒充值
    lowBalance: Number(process.env.WXRANK_LOW_BALANCE ?? 200),
  },
  // LLM（B3 起用；现在留空 → 走 MockRunner）
  llm: {
    provider: process.env.LLM_PROVIDER ?? 'mock',
    model: process.env.LLM_MODEL ?? 'mock',
    apiKey: process.env.LLM_API_KEY ?? '',
    baseURL: process.env.LLM_BASE_URL ?? '',
    /** 每次 LLM 请求硬超时（毫秒），挡连接 stall（稳定性方案 L0.2）。 */
    timeoutMs: Number(process.env.LLM_TIMEOUT_MS ?? 180_000),
  },
  /**
   * 备用 LLM（稳定性方案 L2.1）：主模型调用失败（供应商 4xx/5xx、网络、非中止类超时）时自动切到它。
   * 只有配了 apiKey/provider/model 才启用；针对 7/25「单一 DeepSeek 供应商变更即全站瘫」的根因。
   * 建议配一个**不同供应商**（如通义/智谱/OpenAI 兼容），别和主用同源，才真正抗单点。
   */
  llmFallback: {
    provider: process.env.LLM_FALLBACK_PROVIDER ?? '',
    model: process.env.LLM_FALLBACK_MODEL ?? '',
    apiKey: process.env.LLM_FALLBACK_API_KEY ?? '',
    baseURL: process.env.LLM_FALLBACK_BASE_URL ?? '',
    timeoutMs: Number(process.env.LLM_FALLBACK_TIMEOUT_MS ?? process.env.LLM_TIMEOUT_MS ?? 180_000),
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
