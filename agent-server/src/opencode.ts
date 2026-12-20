import { execFile } from 'node:child_process';
import { isRecord } from './guards.ts';

export const OPENCODE_TIMEOUT_MS = 3_000; // four stages stay under the gateway's 15 s timeout
export const OPENCODE_MAX_BUFFER = 10 * 1024 * 1024;
const SESSION_ID = /^ses_[A-Za-z0-9]+$/;
const OUTCOMES: readonly string[] = ['succeeded', 'failed', 'interrupted'];

export type OpenCodeOutcome = 'succeeded' | 'failed' | 'interrupted';
export interface OpenCodeSession {
  id: string;
  title: string | null;
  directory: string;
  outcome: OpenCodeOutcome | null;
  createdAt: number;
  updatedAt: number;
}
export interface OpenCodeResult { sessions: OpenCodeSession[]; runningIds: string[]; permissionIds: string[] }
export type OpenCodeRunner = (opencodePath: string, args: readonly string[]) => Promise<string>;
export interface QueryOpenCodeOptions { opencodePath: string; run?: OpenCodeRunner }

export function runOpenCode(opencodePath: string, args: readonly string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      opencodePath,
      [...args],
      { shell: false, windowsHide: true, timeout: OPENCODE_TIMEOUT_MS, maxBuffer: OPENCODE_MAX_BUFFER },
      (error, stdout) => (error ? reject(error) : resolve(stdout)),
    );
  });
}

function parseData(raw: string): unknown {
  const parsed: unknown = JSON.parse(raw);
  if (!isRecord(parsed)) throw new Error('OpenCode output is not an object');
  return parsed.data;
}
function isOutcome(value: unknown): value is OpenCodeOutcome {
  return typeof value === 'string' && OUTCOMES.includes(value);
}
function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}
function parseSession(value: unknown): OpenCodeSession | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== 'string' || !SESSION_ID.test(value.id)) return null;
  if (value.parentID !== undefined && value.parentID !== null) return null;
  const { location, time } = value;
  if (!isRecord(location)) return null;
  if (typeof location.directory !== 'string' || location.directory.length === 0) return null;
  if (!isRecord(time)) return null;
  if (!isFiniteNumber(time.created) || !isFiniteNumber(time.updated)) return null;
  if (time.archived !== undefined && time.archived !== null) return null;
  return {
    id: value.id,
    title: typeof value.title === 'string' ? value.title : null,
    directory: location.directory,
    outcome: isOutcome(value.outcome) ? value.outcome : null,
    createdAt: time.created,
    updatedAt: time.updated,
  };
}
export function parseSessions(raw: string): OpenCodeSession[] {
  const data = parseData(raw);
  if (!Array.isArray(data)) throw new Error('OpenCode sessions are not an array');
  return data.map(parseSession).filter((session): session is OpenCodeSession => session !== null);
}
export function parseActiveIds(raw: string): string[] {
  const data = parseData(raw);
  if (!isRecord(data)) throw new Error('OpenCode active sessions are not an object');
  return Object.entries(data).flatMap(([id, value]) => {
    if (!SESSION_ID.test(id)) return [];
    if (!isRecord(value) || value.type !== 'running') return [];
    return [id];
  });
}
export function parseHasPermission(raw: string): boolean {
  const data = parseData(raw);
  if (!Array.isArray(data)) throw new Error('OpenCode permission requests are not an array');
  return data.some(isRecord);
}
export async function queryOpenCode(options: QueryOpenCodeOptions): Promise<OpenCodeResult | null> {
  const { opencodePath, run = runOpenCode } = options;
  const call = (args: readonly string[]) => run(opencodePath, args);
  if ((await call(['service', 'status'])).trim() === 'stopped') return null;
  const sessions = parseSessions(await call(['api', 'GET', '/api/session?parentID=null']));
  const runningIds = parseActiveIds(await call(['api', 'GET', '/api/session/active']));
  const permissions = await Promise.all(
    runningIds.map(async (id) => {
      const raw = await call(['api', 'GET', `/api/session/${id}/permission`]);
      return parseHasPermission(raw) ? [id] : [];
    }),
  );
  return { sessions, runningIds, permissionIds: permissions.flat() };
}
