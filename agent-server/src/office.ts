import type { Agent, OfficeSnapshot, Review } from '@agent-office/shared';
import { parseCliAgents, publicFloors, toAgents, toOpenCodeAgents } from './agents.ts';
import { runAgentsCli } from './cli.ts';
import type { FloorConfig } from './config.ts';
import type { KeepAwake } from './keep-awake.ts';
import { queryOpenCode as queryOpenCodeService, type OpenCodeResult } from './opencode.ts';
import { readReviews as readReviewStatuses } from './reviews.ts';

const CACHE_TTL_MS = 3000;

interface CachedOffice {
  agents: Agent[];
  reviews: Review[];
  updatedAt: number;
}
export interface OfficeServiceOptions {
  claudePath: string;
  opencodePath: string;
  floors: readonly FloorConfig[];
  keepAwake: KeepAwake;
  runCli?: (claudePath: string) => Promise<string>;
  queryOpenCode?: (opencodePath: string) => Promise<OpenCodeResult | null>;
  readReviews?: (floors: readonly FloorConfig[], now: number) => Promise<Review[]>;
  now?: () => number;
}
export interface OfficeService {
  getSnapshot(): Promise<OfficeSnapshot>;
  refresh(): Promise<OfficeSnapshot>;
}
function emptyOpenCode(): OpenCodeResult {
  return { sessions: [], runningIds: [], permissionIds: [] };
}
function logFailure(label: string, error: unknown): void {
  const code =
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof error.code === 'string'
      ? error.code
      : null;
  console.error(code === null ? `${label} failed` : `${label} failed: ${code}`);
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
    readReviews = readReviewStatuses,
    now = Date.now,
  } = options;
  const floorsSnapshot = publicFloors(floors);
  let cached: CachedOffice | null = null;
  let inFlight: Promise<CachedOffice> | null = null;
  let version = 0;

  async function load(startedVersion: number): Promise<CachedOffice> {
    const claude = runCli(claudePath).then(parseCliAgents);
    const opencode = queryOpenCode(opencodePath)
      .then((result) => result ?? emptyOpenCode())
      .catch((error: unknown) => {
        logFailure('OpenCode query', error);
        return emptyOpenCode();
      });
    const reviews = readReviews(floors, now()).catch((error: unknown) => {
      logFailure('Review read', error);
      return [];
    });
    const [parsedClaude, opencodeResult, reviewList] = await Promise.all([claude, opencode, reviews]);
    const updatedAt = now();
    const agents = [
      ...toAgents(parsedClaude, floors),
      ...toOpenCodeAgents(opencodeResult, floors, updatedAt),
    ];
    const office = { agents, reviews: reviewList, updatedAt };
    if (startedVersion === version) {
      cached = office;
      keepAwake.update(agents, reviewList);
    }
    return office;
  }
  function toSnapshot(office: CachedOffice): OfficeSnapshot {
    return { floors: floorsSnapshot, agents: office.agents, reviews: office.reviews, updatedAt: office.updatedAt };
  }
  function startLoad(): Promise<CachedOffice> {
    const startedVersion = version;
    const promise: Promise<CachedOffice> = load(startedVersion).finally(() => {
      if (inFlight === promise) inFlight = null;
    });
    inFlight = promise;
    return promise;
  }
  function getSnapshot(): Promise<OfficeSnapshot> {
    if (cached !== null && now() - cached.updatedAt < CACHE_TTL_MS) return Promise.resolve(toSnapshot(cached));
    inFlight ??= startLoad();
    return inFlight.then(toSnapshot);
  }
  function refresh(): Promise<OfficeSnapshot> {
    cached = null;
    version += 1;
    return startLoad().then(toSnapshot);
  }
  return { getSnapshot, refresh };
}
