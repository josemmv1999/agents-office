import { createReadStream, statSync } from 'node:fs';
import { createServer, type Server, type ServerResponse } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import type { ApiError, PcStatus, PcStatusResponse } from '@agent-office/shared';
import type { PcClient } from './pc.ts';
export const HOST = '127.0.0.1';
const SAFE_METHODS: readonly string[] = ['GET'];
const WAKING_MS = 120_000;
const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.ico': 'image/x-icon', '.woff2': 'font/woff2',
};
export interface ServerOptions {
  allowedOrigins: readonly string[];
  pc: PcClient;
  webDir: string;
  mac: string;
  sendWake: (mac: string) => Promise<void>;
  now?: () => number;
}
function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}
function sendError(res: ServerResponse, status: number, error: ApiError['error']): void {
  sendJson(res, status, { error });
}
export function isOriginAllowed(
  origin: string | undefined,
  method: string,
  allowedOrigins: readonly string[],
): boolean {
  if (origin === undefined) return SAFE_METHODS.includes(method);
  return allowedOrigins.includes(origin);
}
function decodePath(pathname: string): string | null {
  try { return decodeURIComponent(pathname); } catch { return null; }
}
function resolveStatic(root: string, pathname: string): string | null {
  const decoded = decodePath(pathname);
  if (decoded === null) return null;
  const requested = resolve(root, `.${decoded}`);
  const prefix = root.endsWith(sep) ? root : `${root}${sep}`;
  if (requested !== root && !requested.startsWith(prefix)) return null;
  try {
    const stat = statSync(requested);
    if (stat.isFile()) return requested;
    if (stat.isDirectory()) {
      const index = resolve(requested, 'index.html');
      return statSync(index).isFile() ? index : null;
    }
  } catch {}
  return null;
}
function createAppServer(options: ServerOptions): Server {
  const { allowedOrigins, pc, webDir, mac, sendWake, now = Date.now } = options;
  const root = resolve(webDir);
  let wakingUntil: number | null = null;
  let wakeInFlight: Promise<boolean> | null = null;
  async function getPcStatus(): Promise<PcStatus> {
    if ((await pc.getStatus()) === 'online') {
      wakingUntil = null;
      return 'online';
    }
    if (wakeInFlight !== null) return 'waking';
    if (wakingUntil !== null && now() < wakingUntil) return 'waking';
    return 'offline';
  }
  async function wakePc(): Promise<PcStatus | null> {
    if (wakingUntil !== null && now() < wakingUntil) return 'waking';
    const pending =
      wakeInFlight ??
      sendWake(mac)
        .then(() => {
          wakingUntil = now() + WAKING_MS;
          return true;
        })
        .catch((error: unknown) => {
          console.error('Wake-on-LAN failed', error);
          return false;
        })
        .finally(() => {
          wakeInFlight = null;
        });
    wakeInFlight = pending;
    return (await pending) ? 'waking' : null;
  }
  return createServer(async (req, res) => {
    const method = req.method ?? '';
    if (!isOriginAllowed(req.headers.origin, method, allowedOrigins)) {
      sendError(res, 403, 'origin');
      return;
    }
    const [pathname] = (req.url ?? '/').split('?');
    if (method === 'GET' && pathname === '/api/pc/status') {
      const body: PcStatusResponse = { status: await getPcStatus() };
      sendJson(res, 200, body);
      return;
    }
    if (method === 'POST' && pathname === '/api/pc/wake') {
      const status = await wakePc();
      if (status === null) {
        sendError(res, 502, 'wake');
        return;
      }
      const body: PcStatusResponse = { status };
      sendJson(res, 202, body);
      return;
    }
    if (method === 'GET' && pathname === '/api/office') {
      const result = await pc.getOffice();
      if (result === null) sendError(res, 503, 'pc-offline');
      else sendJson(res, result.status, result.body);
      return;
    }
    if (method === 'GET' && !pathname.startsWith('/api/')) {
      const file = resolveStatic(root, pathname);
      if (file === null) {
        sendError(res, 404, 'not-found');
        return;
      }
      res.writeHead(200, { 'content-type': CONTENT_TYPES[extname(file)] ?? 'application/octet-stream' });
      createReadStream(file).on('error', () => res.destroy()).pipe(res);
      return;
    }
    sendError(res, 404, 'not-found');
  });
}
export function startServer(port: number, options: ServerOptions): Promise<Server> {
  const server = createAppServer(options);
  return new Promise((onListening, onError) => {
    server.once('error', onError);
    server.listen(port, HOST, () => onListening(server));
  });
}
