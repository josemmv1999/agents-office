import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { OfficeSnapshot } from '@agent-office/shared';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { loadConfig, validateConfig } from '../src/config.ts';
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
  await Promise.all(
    servers.splice(0).map((server) => new Promise<void>((resolve, reject) => {
      server.closeAllConnections();
      server.close((error) => (error ? reject(error) : resolve()));
    })),
  );
});
type FakeReply = { status: number; body: string };
function urlOf(server: Server): string {
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('Expected TCP address');
  return `http://${address.address}:${address.port}`;
}
async function listen(server: Server): Promise<string> {
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return urlOf(server);
}
async function closedUrl(): Promise<string> {
  const server = createServer();
  const url = await listen(server);
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return url;
}
async function startFakePc(officeReply: FakeReply, healthStatus = 200): Promise<string> {
  const pc = createServer((req, res) => {
    if (req.url === '/api/health') {
      res.writeHead(healthStatus, { 'content-type': 'application/json' });
      res.end(healthStatus === 200 ? '{"ok":true}' : '{"error":"bad"}');
      return;
    }
    res.writeHead(officeReply.status, { 'content-type': 'application/json' });
    res.end(officeReply.body);
  });
  const pcUrl = await listen(pc);
  servers.push(pc);
  return pcUrl;
}
async function startGateway(pcUrl: string, options?: PcClientOptions) {
  const pc = createPcClient(pcUrl, options);
  const server = await startServer(0, { allowedOrigins: ['https://office.example'], pc, webDir });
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
    request({ hostname, port, path }, (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    }).on('error', reject).end();
  });
}
describe('validateConfig', () => {
  const valid = () => ({
    port: 4311,
    allowedOrigins: ['https://office.example'],
    pcUrl: 'http://100.64.0.2:4310',
    webDir,
  });
  it('accepts a valid config', () => {
    expect(validateConfig(valid())).toEqual(valid());
  });
  it('rejects a config that is not an object', () => {
    expect(() => validateConfig(null)).toThrow(/must be an object/);
  });
  it('names the invalid allowedOrigins index', () => {
    const config = { ...valid(), allowedOrigins: ['https://office.example', 'not-an-origin'] };
    expect(() => validateConfig(config)).toThrow(/allowedOrigins\[1\].*origin such as/);
  });
  const invalid: [string, Record<string, unknown>, RegExp][] = [
    ['bad port', { port: 0 }, /port/],
    ['empty origins', { allowedOrigins: [] }, /allowedOrigins/],
    ['invalid pcUrl', { pcUrl: 'http://100.64.0.2:4310/path' }, /pcUrl must be an origin such as/],
    ['relative webDir', { webDir: 'web' }, /webDir/],
    ['missing webDir', { webDir: join(webDir, 'missing') }, /webDir/],
  ];
  it.each(invalid)('rejects %s', (_label, override, message) => {
    expect(() => validateConfig({ ...valid(), ...override })).toThrow(message);
  });
});
describe('loadConfig', () => {
  it('rejects a missing config file', () => {
    expect(() => loadConfig(join(root, 'missing.json'))).toThrow(/cannot read config file.*ENOENT/);
  });
  it('rejects a config file with invalid JSON', () => {
    const file = join(root, 'invalid.json');
    writeFileSync(file, '{');
    expect(() => loadConfig(file)).toThrow(/not valid JSON/);
  });
});
describe('gateway', () => {
  it('listens only on 127.0.0.1', async () => {
    const { server } = await startGateway(await closedUrl());
    const address = server.address();
    expect(address && typeof address !== 'string' ? address.address : null).toBe('127.0.0.1');
  });
  it('serves the web build', async () => {
    const { url } = await startGateway(await closedUrl());
    const response = await fetch(`${url}/`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/html');
    expect(await response.text()).toBe('<h1>office</h1>');
  });
  it('returns 404 for a missing static file', async () => {
    const { url } = await startGateway(await closedUrl());
    expect(await call(url, '/missing.txt')).toEqual({ status: 404, body: { error: 'not-found' } });
  });
  it('rejects a traversal with encoded dots', async () => {
    const { url } = await startGateway(await closedUrl());
    expect(await rawStatus(url, '/%2e%2e/config.local.json')).toBe(404);
  });
  it('rejects a traversal with an encoded slash', async () => {
    const { url } = await startGateway(await closedUrl());
    expect(await rawStatus(url, '/..%2fconfig.local.json')).toBe(404);
  });
  it('reports online pc status', async () => {
    const { url } = await startGateway(await startFakePc({ status: 200, body: '' }));
    expect(await call(url, '/api/pc/status')).toEqual({ status: 200, body: { status: 'online' } });
  });
  it('reports offline pc status when the PC is closed', async () => {
    const { url } = await startGateway(await closedUrl());
    expect(await call(url, '/api/pc/status')).toEqual({ status: 200, body: { status: 'offline' } });
  });
  it('reports offline pc status when health is not ok', async () => {
    const { url } = await startGateway(await startFakePc({ status: 200, body: '' }, 503));
    expect(await call(url, '/api/pc/status')).toEqual({ status: 200, body: { status: 'offline' } });
  });
  it('proxies the office snapshot', async () => {
    const snapshot: OfficeSnapshot = {
      floors: [{ id: 'f', name: 'F', departments: [{ id: 'd', name: 'D' }] }],
      agents: [{ id: 'a', name: 'agent', departmentId: 'd', state: 'working', waitingFor: null, startedAt: 10 }],
      updatedAt: 10,
    };
    const reply = { status: 200, body: JSON.stringify(snapshot) };
    const { url } = await startGateway(await startFakePc(reply));
    expect(await call(url, '/api/office')).toEqual({ status: 200, body: snapshot });
  });
  it('forwards a cli error from the PC', async () => {
    const reply = { status: 502, body: '{"error":"cli"}' };
    const { url } = await startGateway(await startFakePc(reply));
    expect(await call(url, '/api/office')).toEqual({ status: 502, body: { error: 'cli' } });
  });
  it('returns 503 when the office body is not an OfficeSnapshot', async () => {
    const reply = { status: 200, body: '{"bad":true}' };
    const { url } = await startGateway(await startFakePc(reply));
    expect(await call(url, '/api/office')).toEqual({ status: 503, body: { error: 'pc-offline' } });
  });
  it('returns 503 when the office body is not JSON', async () => {
    const reply = { status: 200, body: 'not-json' };
    const { url } = await startGateway(await startFakePc(reply));
    expect(await call(url, '/api/office')).toEqual({ status: 503, body: { error: 'pc-offline' } });
  });
  it('returns 503 when a 502 body is not an ApiError', async () => {
    const reply = { status: 502, body: '{"bad":true}' };
    const { url } = await startGateway(await startFakePc(reply));
    expect(await call(url, '/api/office')).toEqual({ status: 503, body: { error: 'pc-offline' } });
  });
  it('returns 503 when the PC returns 500', async () => {
    const reply = { status: 500, body: '{"error":"cli"}' };
    const { url } = await startGateway(await startFakePc(reply));
    expect(await call(url, '/api/office')).toEqual({ status: 503, body: { error: 'pc-offline' } });
  });
  it('returns 503 when the PC is closed', async () => {
    const { url } = await startGateway(await closedUrl());
    expect(await call(url, '/api/office')).toEqual({ status: 503, body: { error: 'pc-offline' } });
  });
  it('reports offline pc status when the PC hangs', async () => {
    const slowPc = createServer(() => {});
    const pcUrl = await listen(slowPc);
    servers.push(slowPc);
    const { url } = await startGateway(pcUrl, { statusTimeoutMs: 50, officeTimeoutMs: 100 });
    expect(await call(url, '/api/pc/status')).toEqual({ status: 200, body: { status: 'offline' } });
  });
  it('returns 503 when the PC hangs', async () => {
    const slowPc = createServer(() => {});
    const pcUrl = await listen(slowPc);
    servers.push(slowPc);
    const { url } = await startGateway(pcUrl, { statusTimeoutMs: 50, officeTimeoutMs: 100 });
    expect(await call(url, '/api/office')).toEqual({ status: 503, body: { error: 'pc-offline' } });
  });
  it('rejects a foreign Origin', async () => {
    const { url } = await startGateway(await closedUrl());
    const response = await call(url, '/api/pc/status', { headers: { origin: 'https://evil.example' } });
    expect(response).toEqual({ status: 403, body: { error: 'origin' } });
  });
  it('rejects a POST without Origin', async () => {
    const { url } = await startGateway(await closedUrl());
    const response = await call(url, '/api/pc/status', { method: 'POST' });
    expect(response).toEqual({ status: 403, body: { error: 'origin' } });
  });
  it('allows an allowed Origin', async () => {
    const { url } = await startGateway(await closedUrl());
    const response = await call(url, '/api/pc/status', { headers: { origin: 'https://office.example' } });
    expect(response).toEqual({ status: 200, body: { status: 'offline' } });
  });
});
