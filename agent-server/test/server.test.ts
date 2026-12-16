import type { Server } from 'node:http';
import type { OfficeSnapshot } from '@agent-office/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { startServer } from '../src/server.ts';

const servers: Server[] = [];

async function start(
  getOffice: () => Promise<OfficeSnapshot> = async () => ({ floors: [], agents: [], reviews: [], updatedAt: 1 }),
) {
  const server = await startServer(0, { allowedOrigins: ['https://office.example'], getOffice });
  servers.push(server);
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('Expected TCP address');
  return { server, url: `http://${address.address}:${address.port}` };
}

async function health(url: string, init?: RequestInit, path = '/api/health') {
  const response = await fetch(`${url}${path}`, init);
  return { status: response.status, body: await response.json() };
}

afterEach(async () => {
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
});
