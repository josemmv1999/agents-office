import { ChildProcess, execFile } from 'node:child_process';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  OPENCODE_MAX_BUFFER,
  OPENCODE_TIMEOUT_MS,
  parseActiveIds,
  parseHasPermission,
  parseSessions,
  queryOpenCode,
  runOpenCode,
} from '../src/opencode.ts';

vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>();
  return { ...actual, execFile: vi.fn() };
});
const execFileMock = vi.mocked(execFile);
const session = {
  id: 'ses_abc123',
  title: 'Task 14',
  outcome: 'succeeded',
  location: { directory: 'C:\\projects\\web' },
  time: { created: 100, updated: 200 },
};
const parsed = {
  id: 'ses_abc123',
  title: 'Task 14',
  directory: 'C:\\projects\\web',
  outcome: 'succeeded',
  createdAt: 100,
  updatedAt: 200,
};
const raw = (data: unknown) => JSON.stringify({ data });
const parseOne = (entry: unknown) => parseSessions(raw([entry]));

function makeRunner(answers: Record<string, string>) {
  const calls: string[][] = [];
  const run = async (_opencodePath: string, args: readonly string[]): Promise<string> => {
    calls.push([...args]);
    const answer: string | undefined = answers[args.join(' ')];
    if (answer === undefined) throw new Error(`Unexpected call: ${args.join(' ')}`);
    return answer;
  };
  return { calls, run };
}

describe('parseSessions', () => {
  it('parses a session', () => expect(parseSessions(raw([session]))).toEqual([parsed]));
  it('accepts an empty list', () => expect(parseSessions(raw([]))).toEqual([]));
  it('accepts an archived time set to null', () =>
    expect(parseOne({ ...session, time: { ...session.time, archived: null } })).toEqual([parsed]));
  it('accepts a parentID set to null', () => expect(parseOne({ ...session, parentID: null })).toEqual([parsed]));
  it('sets an unknown outcome to null', () =>
    expect(parseOne({ ...session, outcome: 'cancelled' })).toEqual([{ ...parsed, outcome: null }]));
  it('sets a non-text title to null', () =>
    expect(parseOne({ ...session, title: 5 })).toEqual([{ ...parsed, title: null }]));
  it.each([
    ['archived', raw([{ ...session, time: { ...session.time, archived: 3 } }])],
    ['with parentID', raw([{ ...session, parentID: 'ses_parent' }])],
    ['with invalid id', raw([{ ...session, id: 'ses_bad-id' }])],
    ['without location', raw([{ ...session, location: null }])],
    ['with empty directory', raw([{ ...session, location: { directory: '' } }])],
    ['with non-numeric created', raw([{ ...session, time: { created: 'today', updated: 2 } }])],
    [
      'with infinite updated',
      '{"data":[{"id":"ses_abc123","location":{"directory":"x"},"time":{"created":1,"updated":1e999}}]}',
    ],
    ['null', raw([null])],
  ])('drops a session %s', (_label, text) => {
    expect(parseSessions(text)).toEqual([]);
  });
  it.each([
    ['bad JSON', '{'],
    ['non-object JSON', '[]'],
    ['missing data', '{}'],
    ['data not an array', '{"data":{}}'],
  ])('rejects %s', (_label, text) => {
    expect(() => parseSessions(text)).toThrow();
  });
});

describe('parseActiveIds', () => {
  it('keeps a valid running id', () => expect(parseActiveIds(raw({ ses_abc123: { type: 'running' } })))
    .toEqual(['ses_abc123']));
  it('accepts an empty map', () => expect(parseActiveIds(raw({}))).toEqual([]));
  it.each([
    ['injected', raw({ '../injected': { type: 'running' } })],
    ['not running', raw({ ses_abc123: { type: 'idle' } })],
    ['non-object value', raw({ ses_abc123: 'running' })],
  ])('ignores an active entry %s', (_label, text) => {
    expect(parseActiveIds(text)).toEqual([]);
  });
  it.each([
    ['bad JSON', '{'],
    ['non-object JSON', '[]'],
    ['missing data', '{}'],
    ['data not an object', '{"data":[]}'],
  ])('rejects %s', (_label, text) => {
    expect(() => parseActiveIds(text)).toThrow();
  });
});

describe('parseHasPermission', () => {
  it('detects a waiting permission request', () => expect(parseHasPermission(raw([{ id: 'request' }]))).toBe(true));
  it('returns false when there are no requests', () => expect(parseHasPermission(raw([]))).toBe(false));
  it('ignores permission entries that are not objects', () => expect(parseHasPermission(raw([null]))).toBe(false));
  it.each([
    ['bad JSON', '{'],
    ['non-object JSON', '[]'],
    ['missing data', '{}'],
    ['data not an array', '{"data":{}}'],
  ])('rejects %s', (_label, text) => {
    expect(() => parseHasPermission(text)).toThrow();
  });
});

describe('queryOpenCode', () => {
  it('returns null without calling the api when the service is stopped', async () => {
    const { calls, run } = makeRunner({ 'service status': 'stopped\n' });
    expect(await queryOpenCode({ opencodePath: 'opencode.exe', run })).toBeNull();
    expect(calls).toEqual([['service', 'status']]);
  });
  it('queries sessions, active ids and only valid running permissions', async () => {
    const { calls, run } = makeRunner({
      'service status': 'running',
      'api GET /api/session?parentID=null': raw([session]),
      'api GET /api/session/active': raw({
        ses_abc123: { type: 'running' },
        '../injected': { type: 'running' },
        ses_two: { type: 'running' },
      }),
      'api GET /api/session/ses_abc123/permission': raw([{ id: 'request' }]),
      'api GET /api/session/ses_two/permission': raw([]),
    });
    const result = await queryOpenCode({ opencodePath: 'opencode.exe', run });
    expect(calls).toEqual([
      ['service', 'status'],
      ['api', 'GET', '/api/session?parentID=null'],
      ['api', 'GET', '/api/session/active'],
      ['api', 'GET', '/api/session/ses_abc123/permission'],
      ['api', 'GET', '/api/session/ses_two/permission'],
    ]);
    expect(result).toEqual({
      sessions: [parsed],
      runningIds: ['ses_abc123', 'ses_two'],
      permissionIds: ['ses_abc123'],
    });
  });
  it('rejects when a call fails', async () => {
    const run = async (): Promise<string> => {
      throw new Error('boom');
    };
    await expect(queryOpenCode({ opencodePath: 'opencode.exe', run })).rejects.toThrow('boom');
  });
  it('rejects when the session answer is invalid', async () => {
    const { run } = makeRunner({
      'service status': 'running',
      'api GET /api/session?parentID=null': 'not-json',
    });
    await expect(queryOpenCode({ opencodePath: 'opencode.exe', run })).rejects.toThrow();
  });
});

describe('runOpenCode', () => {
  beforeEach(() => execFileMock.mockReset());
  afterEach(() => vi.useRealTimers());
  it('runs opencode with fixed arguments, no shell, no visible console, timeout and maxBuffer', async () => {
    execFileMock.mockImplementation((_file, _args, _options, callback) => {
      callback?.(null, 'ok', '');
      return new ChildProcess();
    });
    await expect(runOpenCode('opencode.exe', ['service', 'status'])).resolves.toBe('ok');
    const [file, args, options] = execFileMock.mock.calls[0];
    expect(file).toBe('opencode.exe');
    expect(args).toEqual(['service', 'status']);
    expect(options).toMatchObject({
      shell: false,
      windowsHide: true,
      timeout: OPENCODE_TIMEOUT_MS,
      maxBuffer: OPENCODE_MAX_BUFFER,
    });
  });
  it('rejects when opencode does not answer', async () => {
    const failure = Object.assign(new Error('not found'), { code: 'ENOENT', cmd: 'opencode.exe' });
    execFileMock.mockImplementation((_file, _args, _options, callback) => {
      callback?.(failure, '', '');
      return new ChildProcess();
    });
    await expect(runOpenCode('opencode.exe', ['service', 'status'])).rejects.toThrow('not found');
  });
  it('rejects when opencode exceeds its timeout', async () => {
    vi.useFakeTimers();
    const timeout = Object.assign(new Error('Timed out'), {
      killed: true,
      code: 'ETIMEDOUT',
      cmd: 'opencode.exe',
    });
    execFileMock.mockImplementation((_file, _args, _options, callback) => {
      setTimeout(() => callback?.(timeout, '', ''), OPENCODE_TIMEOUT_MS);
      return new ChildProcess();
    });
    const promise = runOpenCode('opencode.exe', ['service', 'status']);
    const assertion = expect(promise).rejects.toThrow('Timed out');
    vi.advanceTimersByTime(OPENCODE_TIMEOUT_MS);
    await assertion;
  });
});
