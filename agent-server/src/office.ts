import type { Agent, OfficeSnapshot } from '@agent-office/shared';
import { parseCliAgents, publicFloors, toAgents, toOpenCodeAgents } from './agents.ts';
import { runAgentsCli } from './cli.ts';
import type { FloorConfig } from './config.ts';
import type { KeepAwake } from './keep-awake.ts';
import { queryOpenCode as queryOpenCodeService, type OpenCodeResult } from './opencode.ts';

const CACHE_TTL_MS = 3000;

interface CachedOffice {
  agents: Agent[];
  updatedAt: number;
}
export interface OfficeServiceOptions {
  claudePath: string;
  opencodePath: string;
  floors: readonly FloorConfig[];
  keepAwake: KeepAwake;
  runCli?: (claudePath: string) => Promise<string>;
  queryOpenCode?: (opencodePath: string) => Promise<OpenCodeResult | null>;
  now?: () => number;
}
export interface OfficeService {
  getSnapshot(): Promise<OfficeSnapshot>;
}
function emptyOpenCode(): OpenCodeResult {
  return { sessions: [], runningIds: [], permissionIds: [] };
}
function logOpenCodeError(error: unknown): void {
  const code =
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof error.code === 'string'
      ? error.code
      : null;
  console.error(code === null ? 'OpenCode query failed' : `OpenCode query failed: ${code}`);
}
const defaultQueryOpenCode = (opencodePath: string) => queryOpenCodeService({ opencodePath });
export function createOfficeService(options: OfficeServiceOptions): OfficeService {
  const {
    claudePath,
    opencodePath,
    floors,
    keepAwake,
    runCli = runAgentsCli,
    queryOpenCode = defaultQueryOpenCode,
    now = Date.now,
  } = options;
  const floorsSnapshot = publicFloors(floors);
  let cached: CachedOffice | null = null;
  let inFlight: Promise<CachedOffice> | null = null;

  async function load(): Promise<CachedOffice> {
    const claude = runCli(claudePath).then(parseCliAgents);
    const opencode = queryOpenCode(opencodePath)
      .then((result) => result ?? emptyOpenCode())
      .catch((error: unknown) => {
        logOpenCodeError(error);
        return emptyOpenCode();
      });
    const [parsedClaude, opencodeResult] = await Promise.all([claude, opencode]);
    const updatedAt = now();
    const agents = [
      ...toAgents(parsedClaude, floors),
      ...toOpenCodeAgents(opencodeResult, floors, updatedAt),
    ];
    cached = { agents, updatedAt };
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
