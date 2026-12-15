import { createServer, type Server, type ServerResponse } from 'node:http';
import type { ApiError, OfficeSnapshot } from '@agent-office/shared';

export const HOST = '127.0.0.1';

export interface ServerOptions {
  allowedOrigins: readonly string[];
  getOffice: () => Promise<OfficeSnapshot>;
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

export function isOriginAllowed(
  origin: string | undefined,
  method: string,
  allowedOrigins: readonly string[],
): boolean {
  if (origin === undefined) return method === 'GET' || method === 'HEAD';
  return allowedOrigins.includes(origin);
}

function createAppServer({ allowedOrigins, getOffice }: ServerOptions): Server {
  return createServer(async (req, res) => {
    const method = req.method ?? '';
    if (!isOriginAllowed(req.headers.origin, method, allowedOrigins)) {
      const body: ApiError = { error: 'origin' };
      sendJson(res, 403, body);
      return;
    }
    const [pathname] = (req.url ?? '/').split('?');
    if (method === 'GET' && pathname === '/api/health') {
      sendJson(res, 200, { ok: true });
      return;
    }
    if (method === 'GET' && pathname === '/api/office') {
      try {
        sendJson(res, 200, await getOffice());
      } catch {
        const body: ApiError = { error: 'cli' };
        sendJson(res, 502, body);
      }
      return;
    }
    const body: ApiError = { error: 'not-found' };
    sendJson(res, 404, body);
  });
}

export function startServer(port: number, options: ServerOptions): Promise<Server> {
  const server = createAppServer(options);
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, HOST, () => resolve(server));
  });
}
