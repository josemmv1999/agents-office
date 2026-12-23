import { resolve } from 'node:path';
import type { Agent, Review } from '@agent-office/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FloorConfig } from '../src/config.ts';
import { createOfficeService } from '../src/office.ts';
import type { OpenCodeResult } from '../src/opencode.ts';

const web = resolve('projects', 'web');
const webWt = resolve('projects', 'web-wt');
const floors: FloorConfig[] = [
  { id: 'f', name: 'Floor', style: 'office',
    departments: [{ id: 'web', name: 'Web', path: web, isGitRepo: true, worktreesPath: webWt, worktreeFiles: [] }] },
];
const keepAwake = { update: () => {} };
const raw = JSON.stringify([
  { id: 'a', cwd: web, kind: 'background', startedAt: 10, state: 'working', name: 'agent' },
  { id: 'i', cwd: web, kind: 'interactive', startedAt: 11, state: 'working' },
]);
const rawSecond = JSON.stringify([
  { id: 'b', cwd: web, kind: 'background', startedAt: 10, state: 'working', name: 'agent' },
]);
const opencodeOptions = { opencodePath: 'opencode.exe', queryOpenCode: async () => null };
const opencodeSession = {
  id: 'ses_oc1',
  title: 'DeepSeek task',
  directory: web,
  outcome: null,
  createdAt: 20,
  updatedAt: 30,
};
const opencodeWorking: OpenCodeResult = {
  sessions: [opencodeSession],
  runningIds: ['ses_oc1'],
  permissionIds: [],
};
const review: Review = {
  id: 'web:feat/review',
  departmentId: 'web',
  branch: 'feat/review',
  round: 1,
  maxRounds: 3,
  phase: 'reviewing',
  updatedAt: 40,
};

afterEach(() => vi.restoreAllMocks());

describe('createOfficeService', () => {
  it('caches the CLI result for 3 seconds', async () => {
    let now = 1000;
    let calls = 0;
    let opencodeCalls = 0;
    const service = createOfficeService({
      claudePath: 'claude.exe',
      opencodePath: 'opencode.exe',
      floors,
      keepAwake,
      runCli: async () => {
        calls += 1;
        return raw;
      },
      queryOpenCode: async () => {
        opencodeCalls += 1;
        return null;
      },
      now: () => now,
    });
    const first = await service.getSnapshot();
    expect(calls).toBe(1);
    expect(opencodeCalls).toBe(1);
    expect(first.agents.map((agent) => agent.id)).toEqual(['a']);
    expect(first.floors).toEqual([
      { id: 'f', name: 'Floor', style: 'office', departments: [{ id: 'web', name: 'Web', isGitRepo: true }] },
    ]);
    expect(first.updatedAt).toBe(1000);
    now = 3999;
    expect(await service.getSnapshot()).toEqual(first);
    expect(calls).toBe(1);
    expect(opencodeCalls).toBe(1);
    now = 4000;
    await service.getSnapshot();
    expect(calls).toBe(2);
    expect(opencodeCalls).toBe(2);
  });

  it('drops the cache and queries again inside it on refresh', async () => {
    let calls = 0;
    const service = createOfficeService({
      claudePath: 'claude.exe',
      ...opencodeOptions,
      floors,
      keepAwake,
      runCli: async () => {
        calls += 1;
        return raw;
      },
      now: () => 1000,
    });
    await service.getSnapshot();
    await service.refresh();
    expect(calls).toBe(2);
  });

  it('starts a second CLI query on refresh while the first is still pending', async () => {
    let resolveFirst: (value: string) => void = () => {};
    let calls = 0;
    const service = createOfficeService({
      claudePath: 'claude.exe',
      ...opencodeOptions,
      floors,
      keepAwake,
      runCli: () => {
        calls += 1;
        if (calls === 1) return new Promise<string>((resolve) => { resolveFirst = resolve; });
        return Promise.resolve(rawSecond);
      },
      now: () => 1000,
    });
    const first = service.getSnapshot();
    const refreshed = service.refresh();
    expect(calls).toBe(2);
    expect((await refreshed).agents.map((agent) => agent.id)).toEqual(['b']);
    resolveFirst(raw);
    await first;
  });

  it('keeps the refreshed result when the older query ends after it', async () => {
    let resolveFirst: (value: string) => void = () => {};
    let calls = 0;
    const service = createOfficeService({
      claudePath: 'claude.exe',
      ...opencodeOptions,
      floors,
      keepAwake,
      runCli: () => {
        calls += 1;
        if (calls === 1) return new Promise<string>((resolve) => { resolveFirst = resolve; });
        return Promise.resolve(rawSecond);
      },
      now: () => 1000,
    });
    const first = service.getSnapshot();
    await service.refresh();
    resolveFirst(raw);
    await first;
    expect((await service.getSnapshot()).agents.map((agent) => agent.id)).toEqual(['b']);
  });

  it('does not pass the older query to keep-awake when it ends after refresh', async () => {
    let resolveFirst: (value: string) => void = () => {};
    let calls = 0;
    const updates: (readonly Agent[])[] = [];
    const service = createOfficeService({
      claudePath: 'claude.exe',
      ...opencodeOptions,
      floors,
      keepAwake: { update: (agents) => updates.push(agents) },
      runCli: () => {
        calls += 1;
        if (calls === 1) return new Promise<string>((resolve) => { resolveFirst = resolve; });
        return Promise.resolve(rawSecond);
      },
      now: () => 1000,
    });
    const first = service.getSnapshot();
    await service.refresh();
    resolveFirst(raw);
    await first;
    expect(updates.map((agents) => agents.map((agent) => agent.id))).toEqual([['b']]);
  });

  it('shares a single CLI call between concurrent requests', async () => {
    let resolveCli: (value: string) => void = () => {};
    let calls = 0;
    let opencodeCalls = 0;
    const service = createOfficeService({
      claudePath: 'claude.exe',
      opencodePath: 'opencode.exe',
      floors,
      keepAwake,
      runCli: () => {
        calls += 1;
        return new Promise<string>((resolve) => {
          resolveCli = resolve;
        });
      },
      queryOpenCode: async () => {
        opencodeCalls += 1;
        return null;
      },
    });
    const first = service.getSnapshot();
    const second = service.getSnapshot();
    resolveCli(raw);
    const snapshots = await Promise.all([first, second]);
    expect(calls).toBe(1);
    expect(opencodeCalls).toBe(1);
    expect(snapshots[0]).toEqual(snapshots[1]);
  });

  it('propagates CLI errors and retries on the next call', async () => {
    let calls = 0;
    const service = createOfficeService({
      claudePath: 'claude.exe',
      ...opencodeOptions,
      floors,
      keepAwake,
      runCli: async () => {
        calls += 1;
        if (calls === 1) throw new Error('boom');
        return raw;
      },
    });
    await expect(service.getSnapshot()).rejects.toThrow();
    expect((await service.getSnapshot()).agents).toHaveLength(1);
    expect(calls).toBe(2);
  });

  it('updates keep-awake after a successful query and not after a failure', async () => {
    const updates: (readonly Agent[])[] = [];
    let fail = true;
    const service = createOfficeService({
      claudePath: 'claude.exe',
      ...opencodeOptions,
      floors,
      keepAwake: { update: (agents) => updates.push(agents) },
      runCli: async () => {
        if (fail) {
          fail = false;
          throw new Error('boom');
        }
        return raw;
      },
    });
    await expect(service.getSnapshot()).rejects.toThrow();
    expect(updates).toEqual([]);
    const snapshot = await service.getSnapshot();
    expect(updates).toEqual([snapshot.agents]);
  });

  it('merges Claude and OpenCode agents with their engines', async () => {
    const service = createOfficeService({
      claudePath: 'claude.exe',
      ...opencodeOptions,
      floors,
      keepAwake,
      runCli: async () => raw,
      queryOpenCode: async () => opencodeWorking,
    });
    const snapshot = await service.getSnapshot();
    expect(snapshot.agents.map((agent) => [agent.id, agent.engine])).toEqual([
      ['a', 'claude'],
      ['ses_oc1', 'opencode'],
    ]);
  });

  it('logs an OpenCode failure without its text and keeps the Claude part', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const failure = Object.assign(new Error('C:\\secret\\output'), { code: 'ETIMEDOUT' });
    const service = createOfficeService({
      claudePath: 'claude.exe',
      ...opencodeOptions,
      floors,
      keepAwake,
      runCli: async () => raw,
      queryOpenCode: async () => {
        throw failure;
      },
    });
    const snapshot = await service.getSnapshot();
    expect(snapshot.agents.map((agent) => agent.id)).toEqual(['a']);
    expect(log).toHaveBeenCalledWith('OpenCode query failed: ETIMEDOUT');
  });

  it('answers without OpenCode agents when the service is stopped', async () => {
    const service = createOfficeService({
      claudePath: 'claude.exe',
      ...opencodeOptions,
      floors,
      keepAwake,
      runCli: async () => raw,
      queryOpenCode: async () => null,
    });
    const snapshot = await service.getSnapshot();
    expect(snapshot.agents.map((agent) => agent.id)).toEqual(['a']);
  });

  it('rejects when Claude fails even if OpenCode answered', async () => {
    const service = createOfficeService({
      claudePath: 'claude.exe',
      ...opencodeOptions,
      floors,
      keepAwake,
      runCli: async () => {
        throw new Error('boom');
      },
      queryOpenCode: async () => opencodeWorking,
    });
    await expect(service.getSnapshot()).rejects.toThrow('boom');
  });

  it('starts both queries before either resolves', async () => {
    const started: string[] = [];
    let resolveCli: (value: string) => void = () => {};
    let resolveOpenCode: (value: OpenCodeResult | null) => void = () => {};
    const service = createOfficeService({
      claudePath: 'claude.exe',
      ...opencodeOptions,
      floors,
      keepAwake,
      runCli: () => {
        started.push('claude');
        return new Promise<string>((resolve) => {
          resolveCli = resolve;
        });
      },
      queryOpenCode: () => {
        started.push('opencode');
        return new Promise<OpenCodeResult | null>((resolve) => {
          resolveOpenCode = resolve;
        });
      },
    });
    const pending = service.getSnapshot();
    expect(started).toEqual(['claude', 'opencode']);
    resolveCli(raw);
    resolveOpenCode(opencodeWorking);
    const snapshot = await pending;
    expect(snapshot.agents.map((agent) => agent.id)).toEqual(['a', 'ses_oc1']);
  });

  it('passes an OpenCode working agent to keep-awake', async () => {
    const updates: (readonly Agent[])[] = [];
    const service = createOfficeService({
      claudePath: 'claude.exe',
      ...opencodeOptions,
      floors,
      keepAwake: { update: (agents) => updates.push(agents) },
      runCli: async () => '[]',
      queryOpenCode: async () => opencodeWorking,
    });
    await service.getSnapshot();
    expect(updates).toEqual([
      [
        {
          id: 'ses_oc1',
          name: 'DeepSeek task',
          departmentId: 'web',
          engine: 'opencode',
          state: 'working',
          waitingFor: null,
          startedAt: 20,
        },
      ],
    ]);
  });

  it('includes reviews from the status reader in the snapshot', async () => {
    const service = createOfficeService({
      claudePath: 'claude.exe',
      ...opencodeOptions,
      floors,
      keepAwake,
      runCli: async () => raw,
      readReviews: async () => [review],
    });
    expect((await service.getSnapshot()).reviews).toEqual([review]);
  });

  it('passes the reviews to keep-awake', async () => {
    const updates: (readonly Review[])[] = [];
    const service = createOfficeService({
      claudePath: 'claude.exe',
      ...opencodeOptions,
      floors,
      keepAwake: { update: (_agents, reviews = []) => updates.push(reviews) },
      runCli: async () => '[]',
      readReviews: async () => [review],
    });
    await service.getSnapshot();
    expect(updates).toEqual([[review]]);
  });

  it('logs a review read failure without its text and keeps the agents', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const failure = Object.assign(new Error('C:\\secret\\.opencode'), { code: 'EACCES' });
    const service = createOfficeService({
      claudePath: 'claude.exe',
      ...opencodeOptions,
      floors,
      keepAwake,
      runCli: async () => raw,
      readReviews: () => Promise.reject(failure),
    });
    const snapshot = await service.getSnapshot();
    expect(snapshot.reviews).toEqual([]);
    expect(snapshot.agents.map((agent) => agent.id)).toEqual(['a']);
    expect(log).toHaveBeenCalledWith('Review read failed: EACCES');
  });

  it('starts reading reviews before the CLI answers', async () => {
    const started: string[] = [];
    let resolveCli: (value: string) => void = () => {};
    const service = createOfficeService({
      claudePath: 'claude.exe',
      ...opencodeOptions,
      floors,
      keepAwake,
      runCli: () => {
        started.push('claude');
        return new Promise<string>((resolve) => { resolveCli = resolve; });
      },
      readReviews: async () => {
        started.push('reviews');
        return [];
      },
    });
    const pending = service.getSnapshot();
    expect(started).toEqual(['claude', 'reviews']);
    resolveCli(raw);
    await pending;
  });
});
