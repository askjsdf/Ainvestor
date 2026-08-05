const isProd = process.env.NODE_ENV === 'production';

export const config = {
  isProd,
  port: Number(process.env.PORT ?? 3001),
  jwtSecret: process.env.JWT_SECRET ?? 'dev-secret-change-me',
  accessTtl: process.env.ACCESS_TTL ?? '15m',
  // 会话保持 30 天（滑动窗口）：只要用户在 30 天内来用过，refresh 就轮换、窗口顺延，基本不掉线。
  refreshTtl: process.env.REFRESH_TTL ?? '30d',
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
    /**
     * 模型上下文窗口（token）。上下文预算管理的地基（P1）。
     * DeepSeek V4 架构支持 1M / 输出 384K。工作窗口默认取 256K：
     * 实测多文件项目语料可达 ~147K（见多文件案例），128K 装不下 → 提到 256K 才能「全灌不截」；
     * 暂不上 1M（更慢更贵、且需确认 API 真开放）。可用 env 调整。
     */
    contextTokens: Number(process.env.LLM_CONTEXT_TOKENS ?? 256_000),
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
   * 上下文注入预算（**token**，P1 起从字符改为 token 制，与 llm.contextTokens 对齐）。
   * 分层分配：各段独立封顶；单次最重调用（如 Memo 综合）约 sources+reports+factCard，
   * 远小于 128K 窗口。质量优先、吃满窗口；按需用 env 调整。
   * 参考：128K × 0.7 安全系数 ≈ 90K 可用输入 token，足以容纳下列各项之和 + 输出预留。
   */
  ctx: {
    sourcesTokens: Number(process.env.CTX_SOURCES_TOKENS ?? 120_000), // 上传资料注入上限（多文件公平分配）：容纳去重后 ~113K 语料全灌
    reportsTokens: Number(process.env.CTX_REPORTS_TOKENS ?? 16_000), // 已有报告注入上限
    historyTokens: Number(process.env.CTX_HISTORY_TOKENS ?? 8_000), // 对话历史注入上限
    factCardTokens: Number(process.env.CTX_FACTCARD_TOKENS ?? 3_000), // 项目档案卡上限（常驻）
    // 逐文件保底 token：多文件时每份至少注入这么多，杜绝「后传文件（财务/访谈）被整段切掉」。
    perSourceFloorTokens: Number(process.env.CTX_PER_SOURCE_FLOOR_TOKENS ?? 3_000),
    // 背景调查(overview)每模块注入的资料字符上限。原硬编码 30K 太小 → 靠后的财务表被漏掉、报"未披露"。
    // 提到 220K 字符（≈ 覆盖去重后 ~113K token 全语料）；注意每模块都注入一次，会显著增加背景调查耗时/成本，需观测。
    overviewChars: Number(process.env.CTX_OVERVIEW_CHARS ?? 220_000),
    // 专家私聊/群聊注入的资料 token 上限。**不可用全量**：实测把 ~113K token 灌进单次 chat 会让请求过大、
    // 连接被中断（undici terminated）。40K 已实测稳定返回，且配合「高优先文件前置」能覆盖财务模型等关键材料。
    chatSourcesTokens: Number(process.env.CTX_CHAT_SOURCES_TOKENS ?? 40_000),
  },
};
