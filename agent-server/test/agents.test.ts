import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { assignDepartment, parseCliAgents, publicFloors, toAgents } from '../src/agents.ts';
import type { FloorConfig } from '../src/config.ts';

function makeFloors(entries: [string, string][]): FloorConfig[] {
  return [{ id: 'floor', name: 'Floor', departments: entries.map(([id, path]) => ({ id, name: id, path })) }];
}

describe('parseCliAgents', () => {
  const base = { id: 'abc', cwd: 'C:\\projects\\web', kind: 'background', startedAt: 100, state: 'working' };

  it('parses background agents and optional fields', () => {
    const raw = JSON.stringify([
      { ...base, name: 'revisor', waitingFor: 'input needed' },
      { ...base, id: 'def', name: 123, waitingFor: 5, status: 'waiting' },
    ]);
    expect(parseCliAgents(raw)).toEqual([
      { id: 'abc', name: 'revisor', cwd: base.cwd, state: 'working', waitingFor: 'input needed', startedAt: 100 },
      { id: 'def', name: null, cwd: base.cwd, state: 'working', waitingFor: null, startedAt: 100 },
    ]);
  });

  it('filters interactive agents and discards malformed entries', () => {
    const raw = JSON.stringify([
      { ...base, id: 'interactive', kind: 'interactive' },
      { ...base, id: '' },
      { ...base, id: 'state', state: 'paused' },
      { ...base, id: 'date', startedAt: 'today' },
      null,
      'text',
      { ...base, id: 'ok', state: 'blocked', name: 'ok' },
    ]);
    expect(parseCliAgents(raw).map((agent) => agent.id)).toEqual(['ok']);
  });

  it('accepts an empty list', () => {
    expect(parseCliAgents('[]')).toEqual([]);
  });

  it('rejects invalid JSON and non-array output', () => {
    expect(() => parseCliAgents('{')).toThrow();
    expect(() => parseCliAgents('{}')).toThrow();
  });
});

describe('assignDepartment', () => {
  const web = resolve('projects', 'web');
  const webOld = resolve('projects', 'web-old');
  const nested = resolve(web, 'nested');
  const config = makeFloors([['web', web], ['web-old', webOld], ['nested', nested]]);

  it('matches exact paths, subdirectories and worktrees, preferring the longest path', () => {
    expect(assignDepartment(web, config)).toBe('web');
    expect(assignDepartment(resolve(web, 'src', 'file.ts'), config)).toBe('web');
    expect(assignDepartment(resolve(web, '.claude', 'worktrees', 'task'), config)).toBe('web');
    expect(assignDepartment(resolve(web, 'nested', '.claude', 'worktrees', 'task'), config)).toBe('nested');
  });

  it('does not confuse similar prefixes and ignores outside paths', () => {
    expect(assignDepartment(resolve(webOld, 'src'), config)).toBe('web-old');
    expect(assignDepartment(resolve('projects', 'web2'), config)).toBeNull();
    expect(assignDepartment(resolve('projects', 'other'), config)).toBeNull();
  });

  it('normalizes separators and Windows case', () => {
    expect(assignDepartment(web.replaceAll('\\', '/'), config)).toBe('web');
    if (process.platform === 'win32') expect(assignDepartment(web.toUpperCase(), config)).toBe('web');
  });
});

describe('toAgents and publicFloors', () => {
  it('keeps only assigned agents and strips paths from floors', () => {
    const web = resolve('projects', 'web');
    const config = makeFloors([['web', web]]);
    const parsed = parseCliAgents(
      JSON.stringify([
        { id: 'a', cwd: web, kind: 'background', startedAt: 5, state: 'done', name: 'n' },
        { id: 'b', cwd: resolve('elsewhere'), kind: 'background', startedAt: 6, state: 'done' },
      ]),
    );
    expect(toAgents(parsed, config)).toEqual([
      { id: 'a', name: 'n', departmentId: 'web', engine: 'claude', state: 'done', waitingFor: null, startedAt: 5 },
    ]);
    expect(publicFloors(config)).toEqual([{ id: 'floor', name: 'Floor', departments: [{ id: 'web', name: 'web' }] }]);
  });
});
