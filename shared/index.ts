export type AgentState = 'working' | 'blocked' | 'done' | 'failed' | 'stopped';
export type PcStatus = 'unknown' | 'online' | 'offline' | 'waking';

export interface Department { id: string; name: string }
export interface Floor { id: string; name: string; departments: Department[] }

export interface Agent {
  id: string;
  name: string | null;
  departmentId: string;
  state: AgentState;
  waitingFor: string | null;
  startedAt: number;
}

export interface OfficeSnapshot { floors: Floor[]; agents: Agent[]; updatedAt: number }
export interface PcStatusResponse { status: PcStatus }
export interface ApiError { error: 'cli' | 'pc-offline' | 'origin' | 'not-found' | 'wake' }
const AGENT_STATE_FLAGS: Record<AgentState, true> = {
  working: true,
  blocked: true,
  done: true,
  failed: true,
  stopped: true,
};
const API_ERROR_FLAGS: Record<ApiError['error'], true> = {
  cli: true,
  'pc-offline': true,
  origin: true,
  'not-found': true,
  wake: true,
};
export const AGENT_STATES: readonly string[] = Object.keys(AGENT_STATE_FLAGS);
export const API_ERRORS: readonly string[] = Object.keys(API_ERROR_FLAGS);
