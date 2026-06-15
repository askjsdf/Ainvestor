import { WebSocketServer, type WebSocket } from 'ws';
import type { Server } from 'node:http';
import type { AgentEvent } from '@ainvestor/shared';
import { verifyToken } from '../auth';
import { eventHub } from '../events/hub';

/** 把 WS 网关挂到 Node http server 上。鉴权走 query token；订阅项目事件流。 */
export function attachWs(server: Server): void {
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', async (ws: WebSocket, req) => {
    const url = new URL(req.url ?? '', 'http://localhost');
    const projectId = url.searchParams.get('projectId') ?? '';
    const token = url.searchParams.get('token') ?? '';
    const auth = token ? await verifyToken(token) : null;
    if (!projectId || !auth) {
      ws.close(4001, 'unauthorized');
      return;
    }

    const send = (obj: unknown) => {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(obj));
    };
    send({ type: 'hello-ok', projectId, at: new Date().toISOString() });

    const unsub = eventHub.subscribe(projectId, (e: AgentEvent) => send(e));
    const hb = setInterval(() => {
      if (ws.readyState === ws.OPEN) ws.ping();
    }, 30000);

    ws.on('message', async (raw) => {
      try {
        const m = JSON.parse(String(raw)) as { type?: string; sinceSeq?: number };
        if (m.type === 'resync') {
          const evs = await eventHub.replay(projectId, m.sinceSeq ?? 0);
          for (const e of evs) send(e);
        }
      } catch {
        /* ignore malformed */
      }
    });

    ws.on('close', () => {
      unsub();
      clearInterval(hb);
    });
  });
}
