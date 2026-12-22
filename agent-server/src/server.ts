import { createServer, type Server, type ServerResponse } from 'node:http';
import type { ApiError, OfficeSnapshot, Suggestion } from '@agent-office/shared';
import { MAX_BODY_BYTES, readJsonBody } from './body.ts';
import { isRecord } from './guards.ts';

export const HOST = '127.0.0.1';

export interface ServerOptions {
  allowedOrigins: readonly string[];
  getOffice: () => Promise<OfficeSnapshot>;
  suggest: (task: string) => Promise<Suggestion>;
}

function logBossFailure(error: unknown): void {
  const code =
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof error.code === 'string'
      ? error.code
      : null;
  console.error(code === null ? 'Boss query failed' : `Boss query failed: ${code}`);
}

function parseTask(value: unknown): string | null {
  if (!isRecord(value) || typeof value.task !== 'string') return null;
  if (value.task.includes('\0')) return null;
  const task = value.task.trim();
  if (task.length < 1 || task.length > 4000) return null;
  return task;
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

function createAppServer({ allowedOrigins, getOffice, suggest }: ServerOptions): Server {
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
    if (method === 'POST' && pathname === '/api/suggestions') {
      const task = parseTask(await readJsonBody(req, MAX_BODY_BYTES));
      if (task === null) {
        const body: ApiError = { error: 'invalid' };
        sendJson(res, 400, body);
        return;
      }
      try {
        sendJson(res, 200, await suggest(task));
      } catch (error) {
        logBossFailure(error);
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
