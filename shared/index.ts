export type AgentState = 'working' | 'blocked' | 'done' | 'failed' | 'stopped';
export type AgentEngine = 'claude' | 'opencode';
export type ReviewPhase = 'checks' | 'reviewing' | 'fixing' | 'approved' | 'stopped';
export type PcStatus = 'unknown' | 'online' | 'offline' | 'waking';
export type FloorStyle = 'office' | 'library' | 'study' | 'classroom' | 'parcels' | 'forge' | 'servers';

export interface Department { id: string; name: string; isGitRepo: boolean }
export interface Floor { id: string; name: string; style: FloorStyle; departments: Department[] }

export interface Agent {
  id: string;
  name: string | null;
  departmentId: string;
  engine: AgentEngine;
  state: AgentState;
  waitingFor: string | null;
  startedAt: number;
}

export interface Review {
  id: string;
  departmentId: string;
  branch: string;
  round: number;
  maxRounds: number;
  phase: ReviewPhase;
  updatedAt: number;
}

export interface OfficeSnapshot { floors: Floor[]; agents: Agent[]; reviews: Review[]; updatedAt: number }
export interface PcStatusResponse { status: PcStatus }
export interface SuggestionRequest { task: string }
export interface Suggestion {
  engine: AgentEngine;
  source: 'rule' | 'boss';
  reason: string | null;
}
export interface TaskRequest {
  requestId: string; departmentId: string; engine: AgentEngine; task: string;
}
export interface TaskResponse { agentId: string }
export interface ApiError {
  error: 'cli' | 'pc-offline' | 'origin' | 'not-found' | 'wake' | 'invalid' | 'untrusted' | 'launch';
}
const AGENT_ENGINE_FLAGS: Record<AgentEngine, true> = { claude: true, opencode: true };
const AGENT_STATE_FLAGS: Record<AgentState, true> = {
  working: true,
  blocked: true,
  done: true,
  failed: true,
  stopped: true,
};
const REVIEW_PHASE_FLAGS: Record<ReviewPhase, true> = {
  checks: true,
  reviewing: true,
  fixing: true,
  approved: true,
  stopped: true,
};
const FLOOR_STYLE_FLAGS: Record<FloorStyle, true> = {
  office: true,
  library: true,
  study: true,
  classroom: true,
  parcels: true,
  forge: true,
  servers: true,
};
const API_ERROR_FLAGS: Record<ApiError['error'], true> = {
  cli: true,
  'pc-offline': true,
  origin: true,
  'not-found': true,
  wake: true,
  invalid: true,
  untrusted: true, launch: true,
};
export const AGENT_ENGINES: readonly string[] = Object.keys(AGENT_ENGINE_FLAGS);
export const AGENT_STATES: readonly string[] = Object.keys(AGENT_STATE_FLAGS);
export const REVIEW_PHASES: readonly string[] = Object.keys(REVIEW_PHASE_FLAGS);
export const FLOOR_STYLES: readonly string[] = Object.keys(FLOOR_STYLE_FLAGS);
export const API_ERRORS: readonly string[] = Object.keys(API_ERROR_FLAGS);
