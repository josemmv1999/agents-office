import type { Server } from 'node:http';
import type { OfficeSnapshot, Suggestion } from '@agent-office/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startServer } from '../src/server.ts';

const servers: Server[] = [];
const ORIGIN = 'https://office.example';
const POST_HEADERS = { 'content-type': 'application/json', origin: ORIGIN };
const DEFAULT_SUGGESTION: Suggestion = { engine: 'opencode', source: 'boss', reason: 'Tarea pequeña' };

async function start(
  getOffice: () => Promise<OfficeSnapshot> = async () => ({ floors: [], agents: [], reviews: [], updatedAt: 1 }),
  suggest: (task: string) => Promise<Suggestion> = async () => DEFAULT_SUGGESTION,
) {
  const server = await startServer(0, { allowedOrigins: [ORIGIN], getOffice, suggest });
  servers.push(server);
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('Expected TCP address');
  return { server, url: `http://${address.address}:${address.port}` };
}

async function health(url: string, init?: RequestInit, path = '/api/health') {
  const response = await fetch(`${url}${path}`, init);
  return { status: response.status, body: await response.json() };
}

async function postSuggestion(
  url: string,
  body: string | Uint8Array,
  headers: Record<string, string> = POST_HEADERS,
) {
  const response = await fetch(`${url}/api/suggestions`, { method: 'POST', headers, body });
  return { status: response.status, body: await response.json() };
}

async function expectInvalid(body: string | Uint8Array, headers?: Record<string, string>) {
  const { url } = await start();
  expect(await postSuggestion(url, body, headers)).toEqual({ status: 400, body: { error: 'invalid' } });
}

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  })));
});

describe('agent-server', () => {
  it('listens only on 127.0.0.1', async () => {
    const { server } = await start();
    const address = server.address();
    expect(address && typeof address !== 'string' ? address.address : null).toBe('127.0.0.1');
  });
  it('returns ok on GET /api/health with no Origin or an allowed Origin', async () => {
    const { url } = await start();
    expect(await health(url)).toEqual({ status: 200, body: { ok: true } });
    expect(await health(url, { headers: { origin: 'https://office.example' } })).toEqual({
      status: 200,
      body: { ok: true },
    });
  });
  it('rejects a foreign Origin', async () => {
    const { url } = await start();
    expect(await health(url, { headers: { origin: 'https://evil.example' } })).toEqual({
      status: 403,
      body: { error: 'origin' },
    });
  });
  it('rejects a changing request without Origin', async () => {
    const { url } = await start();
    expect(await health(url, { method: 'POST' })).toEqual({ status: 403, body: { error: 'origin' } });
  });
  it('does not reject a POST with an allowed Origin', async () => {
    const { url } = await start();
    expect(await health(url, { method: 'POST', headers: { origin: 'https://office.example' } })).toEqual({
      status: 404,
      body: { error: 'not-found' },
    });
  });
  it('returns not-found for an unknown route', async () => {
    const { url } = await start();
    expect(await health(url, undefined, '/api/unknown')).toEqual({ status: 404, body: { error: 'not-found' } });
  });
  it('returns the office snapshot', async () => {
    const snapshot: OfficeSnapshot = { floors: [], agents: [], reviews: [], updatedAt: 1 };
    const { url } = await start(async () => snapshot);
    expect(await health(url, undefined, '/api/office')).toEqual({ status: 200, body: snapshot });
  });
  it('returns a cli error when the office snapshot fails', async () => {
    const { url } = await start(async () => {
      throw new Error('boom');
    });
    expect(await health(url, undefined, '/api/office')).toEqual({ status: 502, body: { error: 'cli' } });
  });
  it('returns the suggestion and passes the trimmed task', async () => {
    const suggestion: Suggestion = { engine: 'claude', source: 'boss', reason: 'Toca varias partes' };
    const tasks: string[] = [];
    const { url } = await start(undefined, async (task) => { tasks.push(task); return suggestion; });
    const headers = { ...POST_HEADERS, 'content-type': 'application/json; charset=utf-8' };
    const result = await postSuggestion(url, JSON.stringify({ task: '  Cambia algo  ' }), headers);
    expect(result).toEqual({ status: 200, body: suggestion });
    expect(tasks).toEqual(['Cambia algo']);
  });
  it('rejects a request without content-type', async () =>
    expectInvalid(Buffer.from('{"task":"Cambia algo"}'), { origin: ORIGIN }));
  it('rejects a body that is not JSON', async () => expectInvalid('{'));
  it('rejects a JSON array', async () => expectInvalid('[]'));
  it('rejects a missing task', async () => expectInvalid('{}'));
  it('rejects a task that is a number', async () => expectInvalid('{"task":5}'));
  it('rejects an empty task after trimming', async () => expectInvalid('{"task":"   "}'));
  it('rejects a task longer than 4000 characters', async () =>
    expectInvalid(JSON.stringify({ task: 'a'.repeat(4001) })));
  it('rejects a task with a null character', async () => expectInvalid('{"task":"a\\u0000b"}'));
  it('rejects a body larger than 32 KB', async () =>
    expectInvalid(JSON.stringify({ task: 'a', pad: 'x'.repeat(33 * 1024) })));
  it('returns cli when suggest throws without exposing or logging the task', async () => {
    const task = 'texto secreto de la tarea';
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const error = Object.assign(new Error(task), { code: 'ETIMEDOUT' });
    const { url } = await start(undefined, async () => { throw error; });
    const result = await postSuggestion(url, JSON.stringify({ task }));
    expect(result).toEqual({ status: 502, body: { error: 'cli' } });
    expect(JSON.stringify(result.body)).not.toContain(task);
    expect(spy.mock.calls).toEqual([['Boss query failed: ETIMEDOUT']]);
  });
});
