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
export interface ApiError { error: 'cli' | 'pc-offline' | 'origin' | 'not-found' }
