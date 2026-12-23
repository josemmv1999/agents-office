import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { assignDepartment, parseCliAgents, publicFloors, toAgents, toOpenCodeAgents } from '../src/agents.ts';
import type { DepartmentConfig, FloorConfig } from '../src/config.ts';
import type { OpenCodeResult, OpenCodeSession } from '../src/opencode.ts';

function department(
  id: string, name: string, path: string, worktreesPath = `${path}-wt`, isGitRepo = true,
): DepartmentConfig {
  return { id, name, isGitRepo, path, worktreesPath, worktreeFiles: [] };
}
function makeFloors(entries: [string, string][]): FloorConfig[] {
  const departments = entries.map(([id, path]) => department(id, id, path));
  return [{ id: 'floor', name: 'Floor', style: 'office', departments }];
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

describe('toOpenCodeAgents', () => {
  const today = new Date(2026, 11, 16, 12).getTime();
  const midnight = new Date(2026, 11, 16).getTime();
  const web = resolve('projects', 'web');
  const webFloors = makeFloors([['web', web]]);
  function session(overrides: Partial<OpenCodeSession> = {}): OpenCodeSession {
    return {
      id: 'ses_abc',
      title: 'Task',
      directory: web,
      outcome: 'succeeded',
      createdAt: 100,
      updatedAt: today,
      ...overrides,
    };
  }
  function map(
    entry: OpenCodeSession,
    runningIds: string[] = [],
    permissionIds: string[] = [],
    floors: readonly FloorConfig[] = webFloors,
  ) {
    const result: OpenCodeResult = { sessions: [entry], runningIds, permissionIds };
    return toOpenCodeAgents(result, floors, today);
  }
  const stateTable: [string, Partial<OpenCodeSession>, string[], string[], string, string | null][] = [
    ['running with permission', { outcome: null }, ['ses_abc'], ['ses_abc'], 'blocked', 'permission prompt'],
    ['running without permission', { outcome: null }, ['ses_abc'], [], 'working', null],
    ['succeeded', {}, [], [], 'done', null],
    ['failed', { outcome: 'failed' }, [], [], 'failed', null],
    ['interrupted', { outcome: 'interrupted' }, [], [], 'stopped', null],
  ];

  it.each(stateTable)('maps a %s session', (_label, overrides, runningIds, permissions, state, waitingFor) => {
    expect(map(session(overrides), runningIds, permissions)).toEqual([
      {
        id: 'ses_abc',
        name: 'Task',
        departmentId: 'web',
        engine: 'opencode',
        state,
        waitingFor,
        startedAt: 100,
      },
    ]);
  });

  it('drops a session that is not running and has no outcome', () => {
    expect(map(session({ outcome: null }))).toEqual([]);
  });

  it('keeps a session updated today', () => {
    expect(map(session({ updatedAt: today }))).toHaveLength(1);
  });

  it('drops a session updated yesterday', () => {
    expect(map(session({ updatedAt: midnight - 1 }))).toEqual([]);
  });

  it('keeps a running session updated yesterday', () => {
    const [agent] = map(session({ updatedAt: midnight - 1 }), ['ses_abc']);
    expect(agent.state).toBe('working');
  });

  it('keeps a session updated exactly at midnight', () => {
    expect(map(session({ updatedAt: midnight }))).toHaveLength(1);
  });

  it('assigns a session inside a department path', () => {
    const [agent] = map(session({ directory: resolve(web, 'src') }));
    expect(agent.departmentId).toBe('web');
  });

  it('assigns a session inside a department worktreesPath', () => {
    const worktrees = resolve('projects', 'web-wt');
    const floors: FloorConfig[] = [
      {
        id: 'f',
        name: 'Floor',
        style: 'office',
        departments: [department('web', 'Web', web, worktrees)],
      },
    ];
    const [agent] = map(session({ directory: resolve(worktrees, 'task') }), [], [], floors);
    expect(agent.departmentId).toBe('web');
  });

  it('drops a session outside every path and worktreesPath', () => {
    const worktrees = resolve('projects', 'web-wt');
    const floors: FloorConfig[] = [
      {
        id: 'f',
        name: 'Floor',
        style: 'office',
        departments: [department('web', 'Web', web, worktrees)],
      },
    ];
    const agent = map(session({ directory: resolve('projects', 'other') }), [], [], floors);
    expect(agent).toEqual([]);
  });

  it('prefers a worktreesPath inside another department path', () => {
    const shared = resolve('projects', 'agents-office');
    const worktrees = resolve(shared, 'worktrees');
    const floors: FloorConfig[] = [
      {
        id: 'f',
        name: 'Floor',
        style: 'office',
        departments: [
          department('agents', 'Agents', shared),
          department('other', 'Other', resolve('projects', 'other'), worktrees),
        ],
      },
    ];
    const [agent] = map(session({ directory: resolve(worktrees, 'task') }), [], [], floors);
    expect(agent.departmentId).toBe('other');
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
    expect(publicFloors(config)).toEqual([
      { id: 'floor', name: 'Floor', style: 'office', departments: [{ id: 'web', name: 'web', isGitRepo: true }] },
    ]);
  });

  it('publicFloors returns the style and strips path and worktreesPath', () => {
    const web = resolve('projects', 'web');
    const worktrees = resolve('projects', 'web-wt');
    const floors: FloorConfig[] = [
      {
        id: 'floor',
        name: 'Floor',
        style: 'library',
        departments: [department('web', 'Web', web, worktrees, false)],
      },
    ];
    expect(publicFloors(floors)).toEqual([
      { id: 'floor', name: 'Floor', style: 'library', departments: [{ id: 'web', name: 'Web', isGitRepo: false }] },
    ]);
  });
});
