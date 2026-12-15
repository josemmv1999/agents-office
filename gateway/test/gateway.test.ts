import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { OfficeSnapshot } from '@agent-office/shared';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { validateConfig } from '../src/config.ts';
import { createPcClient, type PcClientOptions } from '../src/pc.ts';
import { startServer } from '../src/server.ts';
const root = mkdtempSync(join(tmpdir(), 'gateway-'));
const webDir = join(root, 'web');
mkdirSync(webDir);
writeFileSync(join(webDir, 'index.html'), '<h1>office</h1>');
writeFileSync(join(root, 'config.local.json'), '{"secret":true}');
afterAll(() => rmSync(root, { recursive: true, force: true }));
const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())))));
});
function urlOf(server: Server): string {
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('Expected TCP address');
  return `http://${address.address}:${address.port}`;
}
async function listen(server: Server): Promise<string> {
  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  return urlOf(server);
}
async function closedUrl(): Promise<string> {
  const server = createServer();
  const url = await listen(server);
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return url;
}
async function startGateway(pcUrl: string, options?: PcClientOptions) {
  const server = await startServer(0, { allowedOrigins: ['https://office.example'], pc: createPcClient(pcUrl, options), webDir });
  servers.push(server);
  return { server, url: urlOf(server) };
}
async function call(url: string, path: string, init?: RequestInit) {
  const response = await fetch(`${url}${path}`, init);
  return { status: response.status, body: await response.json() };
}
function rawStatus(url: string, path: string): Promise<number> {
  const { hostname, port } = new URL(url);
  return new Promise((resolve, reject) => {
    request({ hostname, port, path }, (res) => { res.resume(); resolve(res.statusCode ?? 0); }).on('error', reject).end();
  });
}
describe('validateConfig', () => {
  const valid = () => ({ port: 4311, allowedOrigins: ['https://office.example'], pcUrl: 'http://100.64.0.2:4310', webDir });
  it('accepts a valid config', () => {
    expect(validateConfig(valid())).toEqual(valid());
  });
  const invalid: [string, Record<string, unknown>, RegExp][] = [
    ['bad port', { port: 0 }, /port/],
    ['empty origins', { allowedOrigins: [] }, /allowedOrigins/],
    ['invalid pcUrl', { pcUrl: 'http://100.64.0.2:4310/path' }, /pcUrl/],
    ['relative webDir', { webDir: 'web' }, /webDir/],
    ['missing webDir', { webDir: join(webDir, 'missing') }, /webDir/],
  ];
  it.each(invalid)('rejects %s', (_label, override, message) => {
    expect(() => validateConfig({ ...valid(), ...override })).toThrow(message);
  });
});
describe('gateway', () => {
  it('listens only on 127.0.0.1 and serves the web build', async () => {
    const { server, url } = await startGateway(await closedUrl());
    const address = server.address();
    expect(address && typeof address !== 'string' ? address.address : null).toBe('127.0.0.1');
    const response = await fetch(`${url}/`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/html');
    expect(await response.text()).toBe('<h1>office</h1>');
    expect(await call(url, '/missing.txt')).toEqual({ status: 404, body: { error: 'not-found' } });
    expect(await rawStatus(url, '/%2e%2e/config.local.json')).toBe(404);
  });
  it('reports pc status, proxies office and returns 503 when offline', async () => {
    const snapshot: OfficeSnapshot = { floors: [{ id: 'f', name: 'F', departments: [{ id: 'd', name: 'D' }] }], agents: [], updatedAt: 10 };
    let cliError = false;
    let invalidOffice = false;
    let invalidJson = false;
    const pc = createServer((req, res) => {
      res.writeHead(req.url === '/api/office' && cliError ? 502 : 200, { 'content-type': 'application/json' });
      res.end(req.url === '/api/health' ? '{"ok":true}' : req.url === '/api/office' && cliError ? '{"error":"cli"}' : req.url === '/api/office' && invalidOffice ? '{"bad":true}' : req.url === '/api/office' && invalidJson ? 'not-json' : JSON.stringify(snapshot));
    });
    const pcUrl = await listen(pc);
    servers.push(pc);
    const online = await startGateway(pcUrl);
    expect(await call(online.url, '/api/pc/status')).toEqual({ status: 200, body: { status: 'online' } });
    expect(await call(online.url, '/api/office')).toEqual({ status: 200, body: snapshot });
    cliError = true;
    expect(await call(online.url, '/api/office')).toEqual({ status: 502, body: { error: 'cli' } });
    cliError = false;
    invalidOffice = true;
    expect(await call(online.url, '/api/office')).toEqual({ status: 503, body: { error: 'pc-offline' } });
    invalidOffice = false;
    invalidJson = true;
    expect(await call(online.url, '/api/office')).toEqual({ status: 503, body: { error: 'pc-offline' } });
    const offline = await startGateway(await closedUrl());
    expect(await call(offline.url, '/api/pc/status')).toEqual({ status: 200, body: { status: 'offline' } });
    expect(await call(offline.url, '/api/office')).toEqual({ status: 503, body: { error: 'pc-offline' } });
  });
  it('returns offline and 503 when the PC hangs', async () => {
    const slowPc = createServer(() => {});
    const pcUrl = await listen(slowPc);
    servers.push(slowPc);
    const { url } = await startGateway(pcUrl, { statusTimeoutMs: 50, officeTimeoutMs: 100 });
    expect(await call(url, '/api/pc/status')).toEqual({ status: 200, body: { status: 'offline' } });
    expect(await call(url, '/api/office')).toEqual({ status: 503, body: { error: 'pc-offline' } });
    slowPc.closeAllConnections();
  });
  it('rejects foreign Origins and changes without Origin', async () => {
    const { url } = await startGateway(await closedUrl());
    expect(await call(url, '/api/pc/status', { headers: { origin: 'https://evil.example' } })).toEqual({ status: 403, body: { error: 'origin' } });
    expect(await call(url, '/api/pc/status', { method: 'POST' })).toEqual({ status: 403, body: { error: 'origin' } });
    expect(await call(url, '/api/pc/status', { headers: { origin: 'https://office.example' } })).toEqual({ status: 200, body: { status: 'offline' } });
  });
});
