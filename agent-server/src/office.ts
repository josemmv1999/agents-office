import type { Agent, OfficeSnapshot } from '@agent-office/shared';
import { parseCliAgents, publicFloors, toAgents } from './agents.ts';
import { runAgentsCli } from './cli.ts';
import type { FloorConfig } from './config.ts';
import type { KeepAwake } from './keep-awake.ts';

const CACHE_TTL_MS = 3000;

interface CachedOffice {
  agents: Agent[];
  updatedAt: number;
}
export interface OfficeServiceOptions {
  claudePath: string;
  floors: readonly FloorConfig[];
  keepAwake: KeepAwake;
  runCli?: (claudePath: string) => Promise<string>;
  now?: () => number;
}
export interface OfficeService {
  getSnapshot(): Promise<OfficeSnapshot>;
}
export function createOfficeService(options: OfficeServiceOptions): OfficeService {
  const { claudePath, floors, keepAwake, runCli = runAgentsCli, now = Date.now } = options;
  const floorsSnapshot = publicFloors(floors);
  let cached: CachedOffice | null = null;
  let inFlight: Promise<CachedOffice> | null = null;

  async function load(): Promise<CachedOffice> {
    const agents = toAgents(parseCliAgents(await runCli(claudePath)), floors);
    cached = { agents, updatedAt: now() };
    keepAwake.update(agents);
    return cached;
  }
  function toSnapshot(office: CachedOffice): OfficeSnapshot {
    return { floors: floorsSnapshot, agents: office.agents, reviews: [], updatedAt: office.updatedAt };
  }
  function getSnapshot(): Promise<OfficeSnapshot> {
    if (cached !== null && now() - cached.updatedAt < CACHE_TTL_MS) return Promise.resolve(toSnapshot(cached));
    inFlight ??= load().finally(() => {
      inFlight = null;
    });
    return inFlight.then(toSnapshot);
  }
  return { getSnapshot };
}
