import { resolve } from 'node:path';
import type { Agent } from '@agent-office/shared';
import { describe, expect, it } from 'vitest';
import type { FloorConfig } from '../src/config.ts';
import { createOfficeService } from '../src/office.ts';

const web = resolve('projects', 'web');
const floors: FloorConfig[] = [{ id: 'f', name: 'Floor', departments: [{ id: 'web', name: 'Web', path: web }] }];
const keepAwake = { update: () => {} };
const raw = JSON.stringify([
  { id: 'a', cwd: web, kind: 'background', startedAt: 10, state: 'working', name: 'agent' },
  { id: 'i', cwd: web, kind: 'interactive', startedAt: 11, state: 'working' },
]);

describe('createOfficeService', () => {
  it('caches the CLI result for 3 seconds', async () => {
    let now = 1000;
    let calls = 0;
    const service = createOfficeService({
      claudePath: 'claude.exe',
      floors,
      keepAwake,
      runCli: async () => {
        calls += 1;
        return raw;
      },
      now: () => now,
    });
    const first = await service.getSnapshot();
    expect(calls).toBe(1);
    expect(first.agents.map((agent) => agent.id)).toEqual(['a']);
    expect(first.floors).toEqual([{ id: 'f', name: 'Floor', departments: [{ id: 'web', name: 'Web' }] }]);
    expect(first.updatedAt).toBe(1000);
    now = 3999;
    expect(await service.getSnapshot()).toEqual(first);
    expect(calls).toBe(1);
    now = 4000;
    await service.getSnapshot();
    expect(calls).toBe(2);
  });

  it('shares a single CLI call between concurrent requests', async () => {
    let resolveCli: (value: string) => void = () => {};
    let calls = 0;
    const service = createOfficeService({
      claudePath: 'claude.exe',
      floors,
      keepAwake,
      runCli: () => {
        calls += 1;
        return new Promise<string>((resolve) => {
          resolveCli = resolve;
        });
      },
    });
    const first = service.getSnapshot();
    const second = service.getSnapshot();
    resolveCli(raw);
    const snapshots = await Promise.all([first, second]);
    expect(calls).toBe(1);
    expect(snapshots[0]).toEqual(snapshots[1]);
  });

  it('propagates CLI errors and retries on the next call', async () => {
    let calls = 0;
    const service = createOfficeService({
      claudePath: 'claude.exe',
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
});
