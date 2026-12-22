import {
  AGENT_STATES,
  API_ERRORS,
  type Agent,
  type ApiError,
  type Department,
  type Floor,
  type OfficeSnapshot,
  type PcStatus,
} from '@agent-office/shared';
import { isRecord } from './guards.ts';
const STATUS_TIMEOUT_MS = 2000;
const OFFICE_TIMEOUT_MS = 15_000;
export type OfficeResponse = { status: 200; body: OfficeSnapshot } | { status: 502; body: ApiError };
export interface PcClient {
  getStatus(): Promise<PcStatus>;
  getOffice(): Promise<OfficeResponse | null>;
}
export interface PcClientOptions { statusTimeoutMs?: number; officeTimeoutMs?: number }
function isDepartment(value: unknown): value is Department {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    typeof value.isGitRepo === 'boolean'
  );
}
function isFloor(value: unknown): value is Floor {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    Array.isArray(value.departments) &&
    value.departments.every(isDepartment)
  );
}
function isAgent(value: unknown): value is Agent {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    (value.name === null || typeof value.name === 'string') &&
    typeof value.departmentId === 'string' &&
    typeof value.state === 'string' &&
    AGENT_STATES.includes(value.state) &&
    (value.waitingFor === null || typeof value.waitingFor === 'string') &&
    typeof value.startedAt === 'number'
  );
}
function isOfficeSnapshot(value: unknown): value is OfficeSnapshot {
  return (
    isRecord(value) &&
    Array.isArray(value.floors) &&
    value.floors.every(isFloor) &&
    Array.isArray(value.agents) &&
    value.agents.every(isAgent) &&
    typeof value.updatedAt === 'number'
  );
}
function isApiError(value: unknown): value is ApiError {
  return isRecord(value) && typeof value.error === 'string' && API_ERRORS.includes(value.error);
}
export function createPcClient(pcUrl: string, options: PcClientOptions = {}): PcClient {
  const { statusTimeoutMs = STATUS_TIMEOUT_MS, officeTimeoutMs = OFFICE_TIMEOUT_MS } = options;
  return {
    async getStatus() {
      try {
        const response = await fetch(`${pcUrl}/api/health`, { signal: AbortSignal.timeout(statusTimeoutMs) });
        await response.body?.cancel();
        return response.ok ? 'online' : 'offline';
      } catch {
        return 'offline';
      }
    },
    async getOffice() {
      try {
        const response = await fetch(`${pcUrl}/api/office`, { signal: AbortSignal.timeout(officeTimeoutMs) });
        const body: unknown = await response.json();
        if (response.status === 200 && isOfficeSnapshot(body)) return { status: 200, body };
        if (response.status === 502 && isApiError(body)) return { status: 502, body };
        return null;
      } catch {
        return null;
      }
    },
  };
}
