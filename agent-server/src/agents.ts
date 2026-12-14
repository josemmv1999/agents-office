import { resolve, sep } from 'node:path';
import type { Agent, AgentState, Floor } from '@agent-office/shared';
import type { FloorConfig } from './config.ts';

export interface ParsedAgent {
  id: string;
  name: string | null;
  cwd: string;
  state: AgentState;
  waitingFor: string | null;
  startedAt: number;
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function isAgentState(value: unknown): value is AgentState {
  return value === 'working' || value === 'blocked' || value === 'done' || value === 'failed' || value === 'stopped';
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
  const agents: ParsedAgent[] = [];
  for (const entry of parsed) {
    const agent = parseAgent(entry);
    if (agent !== null) agents.push(agent);
  }
  return agents;
}
function normalizePath(value: string): string {
  const normalized = resolve(value);
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized;
}
function isWithin(parent: string, child: string): boolean {
  const prefix = parent.endsWith(sep) ? parent : `${parent}${sep}`;
  return child === parent || child.startsWith(prefix);
}
export function assignDepartment(cwd: string, floors: readonly FloorConfig[]): string | null {
  const normalizedCwd = normalizePath(cwd);
  let departmentId: string | null = null;
  let longest = -1;
  for (const floor of floors) {
    for (const department of floor.departments) {
      const path = normalizePath(department.path);
      if (isWithin(path, normalizedCwd) && path.length > longest) {
        departmentId = department.id;
        longest = path.length;
      }
    }
  }
  return departmentId;
}
export function toAgents(parsed: readonly ParsedAgent[], floors: readonly FloorConfig[]): Agent[] {
  const agents: Agent[] = [];
  for (const agent of parsed) {
    const departmentId = assignDepartment(agent.cwd, floors);
    if (departmentId === null) continue;
    agents.push({
      id: agent.id,
      name: agent.name,
      departmentId,
      state: agent.state,
      waitingFor: agent.waitingFor,
      startedAt: agent.startedAt,
    });
  }
  return agents;
}
export function publicFloors(floors: readonly FloorConfig[]): Floor[] {
  return floors.map((floor) => ({
    id: floor.id,
    name: floor.name,
    departments: floor.departments.map(({ id, name }) => ({ id, name })),
  }));
}
