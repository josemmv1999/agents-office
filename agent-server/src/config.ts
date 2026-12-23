import { existsSync, readFileSync, statSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { FLOOR_STYLES, type Department, type FloorStyle } from '@agent-office/shared';
import { isRecord } from './guards.ts';

export type DepartmentConfig = Department & {
  path: string;
  worktreesPath: string;
  worktreeFiles: string[];
};
export interface FloorConfig { id: string; name: string; style: FloorStyle; departments: DepartmentConfig[] }
export interface AppConfig {
  port: number;
  allowedOrigins: string[];
  claudePath: string;
  opencodePath: string;
  floors: FloorConfig[];
}
export class ConfigError extends Error {
  constructor(errors: string[]) {
    super(`Invalid config:\n- ${errors.join('\n- ')}`);
    this.name = 'ConfigError';
  }
}
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
function parsePort(value: unknown, errors: string[]): number | null {
  if (typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 65535) return value;
  errors.push('port must be an integer between 1 and 65535');
  return null;
}
function isValidOrigin(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.origin === value;
  } catch {
    return false;
  }
}
function parseOrigins(value: unknown, errors: string[]): string[] | null {
  if (!Array.isArray(value) || value.length === 0) {
    errors.push('allowedOrigins must be an array with at least one origin');
    return null;
  }
  const origins: string[] = [];
  value.forEach((origin, index) => {
    if (isValidOrigin(origin)) origins.push(origin);
    else errors.push(`allowedOrigins[${index}] must be a valid origin URL`);
  });
  return origins;
}
function parseSlug(value: unknown, label: string, seen: Set<string>, errors: string[]): string | null {
  if (typeof value !== 'string' || !SLUG.test(value)) errors.push(`${label} must be a slug`);
  else if (seen.has(value)) errors.push(`${label} "${value}" is duplicated`);
  else {
    seen.add(value);
    return value;
  }
  return null;
}
function parseName(value: unknown, label: string, errors: string[]): string | null {
  if (typeof value === 'string' && value.trim().length > 0) return value;
  errors.push(`${label} must be a non-empty string`);
  return null;
}
function isFloorStyle(value: unknown): value is FloorStyle {
  return typeof value === 'string' && FLOOR_STYLES.includes(value);
}
function parseStyle(value: unknown, label: string, errors: string[]): FloorStyle | null {
  if (value === undefined) return 'office';
  if (isFloorStyle(value)) return value;
  errors.push(`${label} must be one of: ${FLOOR_STYLES.join(', ')}`);
  return null;
}
function parsePath(value: unknown, label: string, kind: 'file' | 'directory', errors: string[]): string | null {
  if (typeof value !== 'string' || !isAbsolute(value)) {
    errors.push(`${label} must be an absolute path`);
    return null;
  }
  try {
    if (kind === 'file' ? statSync(value).isFile() : statSync(value).isDirectory()) return value;
  } catch {}
  errors.push(`${label} does not exist or is not a ${kind}`);
  return null;
}
function fail(errors: string[], message: string): null { errors.push(message); return null; }
function reject(errors: string[], message: string): string[] { errors.push(message); return []; }
function parseWorktreesPath(value: unknown, label: string, defaultPath: string, errors: string[]): string | null {
  if (value === undefined) return defaultPath;
  if (typeof value !== 'string' || !isAbsolute(value)) return fail(errors, `${label} must be an absolute path`);
  if (existsSync(value) && !statSync(value).isDirectory()) return fail(errors, `${label} is not a directory`);
  return value;
}
function isInsideDepartment(departmentPath: string, entry: string): boolean {
  if (isAbsolute(entry)) return false;
  if (entry.split(/[\\/]/).includes('..')) return false;
  const rel = relative(resolve(departmentPath), resolve(departmentPath, entry));
  if (rel === '') return false;
  if (isAbsolute(rel)) return false;
  if (rel === '..') return false;
  return !rel.startsWith(`..${sep}`);
}
function parseWorktreeFiles(value: unknown, label: string, departmentPath: string, errors: string[]): string[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value)) return fail(errors, `${label} must be an array`);
  return value.flatMap((entry, index) => {
    const at = `${label}[${index}]`;
    if (typeof entry !== 'string' || !entry.trim()) return reject(errors, `${at} must be a non-empty string`);
    if (!isInsideDepartment(departmentPath, entry)) return reject(errors, `${at} must be a path inside the department`);
    return [entry];
  });
}
function parseDepartment(value: unknown, label: string, ids: Set<string>, errors: string[]): DepartmentConfig | null {
  if (!isRecord(value)) {
    errors.push(`${label} must be an object`);
    return null;
  }
  const id = parseSlug(value.id, `${label}.id`, ids, errors);
  const name = parseName(value.name, `${label}.name`, errors);
  const path = parsePath(value.path, `${label}.path`, 'directory', errors);
  const basePath = path === null ? null : resolve(path);
  const worktreesPath =
    basePath === null
      ? null
      : parseWorktreesPath(value.worktreesPath, `${label}.worktreesPath`, `${basePath}-wt`, errors);
  const worktreeFiles =
    path === null ? null : parseWorktreeFiles(value.worktreeFiles, `${label}.worktreeFiles`, path, errors);
  if (
    id === null ||
    name === null ||
    path === null ||
    worktreesPath === null ||
    worktreeFiles === null
  ) {
    return null;
  }
  const isGitRepo = existsSync(join(path, '.git'));
  return { id, name, isGitRepo, path, worktreesPath, worktreeFiles };
}
function parseFloor(
  value: unknown,
  label: string,
  floorIds: Set<string>,
  roomIds: Set<string>,
  errors: string[],
): FloorConfig | null {
  if (!isRecord(value)) {
    errors.push(`${label} must be an object`);
    return null;
  }
  const id = parseSlug(value.id, `${label}.id`, floorIds, errors);
  const name = parseName(value.name, `${label}.name`, errors);
  const style = parseStyle(value.style, `${label}.style`, errors);
  if (!Array.isArray(value.departments)) {
    errors.push(`${label}.departments must be an array`);
    return null;
  }
  const departments: DepartmentConfig[] = [];
  value.departments.forEach((department, index) => {
    const parsed = parseDepartment(department, `${label}.departments[${index}]`, roomIds, errors);
    if (parsed !== null) departments.push(parsed);
  });
  return id === null || name === null || style === null ? null : { id, name, style, departments };
}
export function validateConfig(value: unknown): AppConfig {
  if (!isRecord(value)) throw new ConfigError(['config must be an object']);
  const errors: string[] = [];
  const port = parsePort(value.port, errors);
  const allowedOrigins = parseOrigins(value.allowedOrigins, errors);
  const claudePath = parsePath(value.claudePath, 'claudePath', 'file', errors);
  const opencodePath = parsePath(value.opencodePath, 'opencodePath', 'file', errors);
  if (!Array.isArray(value.floors)) throw new ConfigError([...errors, 'floors must be an array']);
  const floorIds = new Set<string>();
  const roomIds = new Set<string>();
  const floors: FloorConfig[] = [];
  value.floors.forEach((floor, index) => {
    const parsed = parseFloor(floor, `floors[${index}]`, floorIds, roomIds, errors);
    if (parsed !== null) floors.push(parsed);
  });
  if (
    port === null ||
    allowedOrigins === null ||
    claudePath === null ||
    opencodePath === null ||
    errors.length > 0
  ) {
    throw new ConfigError(errors);
  }
  return { port, allowedOrigins, claudePath, opencodePath, floors };
}
export function loadConfig(filePath: string): AppConfig {
  let raw: string;
  try {
    raw = readFileSync(filePath, 'utf8');
  } catch {
    throw new ConfigError([`cannot read config file "${filePath}"`]);
  }
  try {
    return validateConfig(JSON.parse(raw));
  } catch (error) {
    if (error instanceof ConfigError) throw error;
    throw new ConfigError([`config file "${filePath}" is not valid JSON`]);
  }
}
