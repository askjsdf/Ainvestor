import { RealClient } from './real/RealClient';
import type { AInvestorClient } from './client';

const configuredApiBase = (import.meta.env.VITE_API_BASE as string | undefined)?.trim();
const fallbackApiBase = import.meta.env.DEV ? '' : 'http://localhost:3002';

export const apiBase = (configuredApiBase ?? fallbackApiBase).replace(/\/$/, '');
export const client: AInvestorClient = new RealClient(apiBase);

export type { AInvestorClient } from './client';
