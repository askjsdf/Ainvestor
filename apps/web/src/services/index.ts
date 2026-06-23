import { RealClient } from './real/RealClient';
import type { AInvestorClient } from './client';

// 默认同源（空 base）：开发走 vite 代理、生产走 nginx 反代 /api 与 /ws，避免跨域 CORS。
// 仅当显式设置 VITE_API_BASE 时才直连其它源。
const configuredApiBase = (import.meta.env.VITE_API_BASE as string | undefined)?.trim();

export const apiBase = (configuredApiBase || '').replace(/\/$/, '');
export const client: AInvestorClient = new RealClient(apiBase);

export type { AInvestorClient } from './client';
