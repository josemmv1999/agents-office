import { createServer, type Server, type ServerResponse } from 'node:http';
import {
  AGENT_ENGINES, type AgentEngine, type ApiError, type OfficeSnapshot, type Suggestion, type TaskRequest,
  type TaskResponse,
} from '@agent-office/shared';
import { MAX_BODY_BYTES, readJsonBody } from './body.ts';
import { isRecord } from './guards.ts';
import { TaskError, type TaskErrorCode } from './tasks.ts';

export const HOST = '127.0.0.1';

export interface ServerOptions {
  allowedOrigins: readonly string[];
  getOffice: () => Promise<OfficeSnapshot>;
  suggest: (task: string) => Promise<Suggestion>;
  launchTask: (request: TaskRequest) => Promise<TaskResponse>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TASK_ERROR_STATUS: Record<TaskErrorCode, number> = { 'not-found': 404, untrusted: 409, launch: 502 };

function logFailure(label: string, error: unknown): void {
  const code = isRecord(error) && typeof error.code === 'string' ? error.code : null;
  console.error(code === null ? `${label} failed` : `${label} failed: ${code}`);
}

function parseTask(value: unknown): string | null {
  if (!isRecord(value) || typeof value.task !== 'string') return null;
  if (value.task.includes('\0')) return null;
  const task = value.task.trim();
  if (task.length < 1 || task.length > 4000) return null;
  return task;
}

function isEngine(value: unknown): value is AgentEngine {
  return typeof value === 'string' && AGENT_ENGINES.includes(value);
}

function parseTaskRequest(value: unknown): TaskRequest | null {
  if (!isRecord(value)) return null;
  const task = parseTask(value);
  if (task === null) return null;
  const { requestId, departmentId, engine } = value;
  if (typeof requestId !== 'string' || !UUID.test(requestId)) return null;
  if (typeof departmentId !== 'string') return null;
  if (!isEngine(engine)) return null;
  return { requestId, departmentId, engine, task };
}

function taskErrorResponse(error: unknown): { status: number; body: ApiError } {
  if (!(error instanceof TaskError)) return { status: 502, body: { error: 'launch' } };
  return { status: TASK_ERROR_STATUS[error.code], body: { error: error.code } };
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

function createAppServer({ allowedOrigins, getOffice, suggest, launchTask }: ServerOptions): Server {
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
        logFailure('Boss query', error);
        const body: ApiError = { error: 'cli' };
        sendJson(res, 502, body);
      }
      return;
    }
    if (method === 'POST' && pathname === '/api/tasks') {
      const request = parseTaskRequest(await readJsonBody(req, MAX_BODY_BYTES));
      if (request === null) {
        const body: ApiError = { error: 'invalid' };
        sendJson(res, 400, body);
        return;
      }
      try {
        sendJson(res, 202, await launchTask(request));
      } catch (error) {
        logFailure('Agent launch', error);
        const { status, body } = taskErrorResponse(error);
        sendJson(res, status, body);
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
