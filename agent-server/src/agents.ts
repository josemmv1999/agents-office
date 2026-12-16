import { resolve, sep } from 'node:path';
import type { Agent, AgentState, Floor } from '@agent-office/shared';
import type { DepartmentConfig, FloorConfig } from './config.ts';
import { isRecord } from './guards.ts';
import type { OpenCodeOutcome, OpenCodeResult, OpenCodeSession } from './opencode.ts';

export interface ParsedAgent {
  id: string;
  name: string | null;
  cwd: string;
  state: AgentState;
  waitingFor: string | null;
  startedAt: number;
}
const AGENT_STATES: readonly string[] = ['working', 'blocked', 'done', 'failed', 'stopped'];
function isAgentState(value: unknown): value is AgentState {
  return typeof value === 'string' && AGENT_STATES.includes(value);
}
function parseAgent(value: unknown): ParsedAgent | null {
  if (!isRecord(value) || value.kind !== 'background') return null;
  const { id, cwd, state, startedAt } = value;
  if (typeof id !== 'string' || id.length === 0) return null;
  if (typeof cwd !== 'string' || cwd.length === 0) return null;
  if (typeof startedAt !== 'number' || !Number.isFinite(startedAt)) return null;
  if (!isAgentState(state)) return null;
  return {
    id,
    cwd,
    state,
    startedAt,
    name: typeof value.name === 'string' ? value.name : null,
    waitingFor: typeof value.waitingFor === 'string' ? value.waitingFor : null,
  };
}
export function parseCliAgents(raw: string): ParsedAgent[] {
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) throw new Error('CLI output is not an array');
  return parsed.map(parseAgent).filter((agent): agent is ParsedAgent => agent !== null);
}
function normalizePath(value: string): string {
  const normalized = resolve(value);
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized;
}
function isWithin(parent: string, child: string): boolean {
  const prefix = parent.endsWith(sep) ? parent : `${parent}${sep}`;
  return child === parent || child.startsWith(prefix);
}
function departmentPaths(department: DepartmentConfig): string[] {
  return department.worktreesPath === undefined
    ? [department.path]
    : [department.path, department.worktreesPath];
}
export function assignDepartment(cwd: string, floors: readonly FloorConfig[]): string | null {
  const normalizedCwd = normalizePath(cwd);
  const best = floors
    .flatMap((floor) => floor.departments)
    .flatMap((department) => departmentPaths(department).map((path) => ({ id: department.id, path })))
    .reduce<{ id: string; length: number } | null>((current, candidate) => {
      const path = normalizePath(candidate.path);
      if (!isWithin(path, normalizedCwd)) return current;
      if (current !== null && current.length >= path.length) return current;
      return { id: candidate.id, length: path.length };
    }, null);
  return best?.id ?? null;
}
export function toAgents(parsed: readonly ParsedAgent[], floors: readonly FloorConfig[]): Agent[] {
  return parsed.flatMap((agent) => {
    const departmentId = assignDepartment(agent.cwd, floors);
    return departmentId === null
      ? []
      : [
          {
            id: agent.id,
            name: agent.name,
            departmentId,
            engine: 'claude',
            state: agent.state,
            waitingFor: agent.waitingFor,
            startedAt: agent.startedAt,
          },
        ];
  });
}
const OUTCOME_STATES: Record<OpenCodeOutcome, AgentState> = {
  succeeded: 'done',
  failed: 'failed',
  interrupted: 'stopped',
};
function startOfLocalDay(now: number): number {
  const date = new Date(now);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}
function openCodeState(
  session: OpenCodeSession,
  isRunning: boolean,
  hasPermission: boolean,
): { state: AgentState; waitingFor: string | null } | null {
  if (isRunning) {
    return hasPermission
      ? { state: 'blocked', waitingFor: 'permission prompt' }
      : { state: 'working', waitingFor: null };
  }
  if (session.outcome === null) return null;
  return { state: OUTCOME_STATES[session.outcome], waitingFor: null };
}
export function toOpenCodeAgents(result: OpenCodeResult, floors: readonly FloorConfig[], now: number): Agent[] {
  const running = new Set(result.runningIds);
  const permissions = new Set(result.permissionIds);
  const today = startOfLocalDay(now);
  return result.sessions.flatMap((session) => {
    const isRunning = running.has(session.id);
    if (!isRunning && session.updatedAt < today) return [];
    const state = openCodeState(session, isRunning, permissions.has(session.id));
    if (state === null) return [];
    const departmentId = assignDepartment(session.directory, floors);
    if (departmentId === null) return [];
    return [
      {
        id: session.id,
        name: session.title,
        departmentId,
        engine: 'opencode',
        ...state,
        startedAt: session.createdAt,
      },
    ];
  });
}
export function publicFloors(floors: readonly FloorConfig[]): Floor[] {
  return floors.map((floor) => ({
    id: floor.id,
    name: floor.name,
    departments: floor.departments.map(({ id, name }) => ({ id, name })),
  }));
}
