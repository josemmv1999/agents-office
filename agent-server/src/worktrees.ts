import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { cp, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { DepartmentConfig } from './config.ts';
import { isRecord } from './guards.ts';

const FETCH_TIMEOUT_MS = 20_000;
const WORKTREE_TIMEOUT_MS = 40_000;
const CLEANUP_TIMEOUT_MS = 20_000;
const MAX_BUFFER = 10 * 1024 * 1024;

export type GitRunner = (cwd: string, args: readonly string[], timeoutMs: number) => Promise<string>;
export interface Worktree { directory: string; remove(): Promise<void>; }
export interface WorktreeOptions { run?: GitRunner; now?: () => number; suffix?: string; }

export function runGit(cwd: string, args: readonly string[], timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' };
    execFile(
      'git',
      [...args],
      { shell: false, windowsHide: true, timeout: timeoutMs, maxBuffer: MAX_BUFFER, cwd, env },
      (error, stdout) => (error ? reject(error) : resolve(stdout)),
    );
  });
}
export function worktreeName(now: number, suffix: string): string {
  const date = new Date(now);
  const monthDay = [String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('');
  return `${date.getFullYear()}${monthDay}-${suffix}`;
}
function failureMessage(message: string, error: unknown): string {
  const code = isRecord(error) ? error.code : null;
  return typeof code === 'string' || typeof code === 'number' ? `${message}: ${code}` : message;
}
async function copyWorktreeFile(departmentPath: string, directory: string, file: string): Promise<void> {
  const destination = join(directory, file);
  await mkdir(dirname(destination), { recursive: true });
  await cp(join(departmentPath, file), destination, { recursive: true });
}
export async function createWorktree(
  department: DepartmentConfig,
  options: WorktreeOptions = {},
): Promise<Worktree> {
  const { run = runGit, now = Date.now, suffix = randomBytes(2).toString('hex') } = options;
  const name = worktreeName(now(), suffix);
  const directory = join(department.worktreesPath, name);
  const branch = `task/${name}`;
  async function remove(): Promise<void> {
    try {
      await run(department.path, ['worktree', 'remove', '--force', directory], CLEANUP_TIMEOUT_MS);
      await run(department.path, ['branch', '-D', branch], CLEANUP_TIMEOUT_MS);
    } catch (error) {
      console.warn(failureMessage('Worktree cleanup failed', error));
    }
  }
  await run(department.path, ['fetch', 'origin'], FETCH_TIMEOUT_MS).catch((error: unknown) =>
    console.warn(failureMessage('Git fetch failed', error)),
  );
  const args = ['worktree', 'add', '--no-track', '-b', branch, directory, 'origin/HEAD'];
  await run(department.path, args, WORKTREE_TIMEOUT_MS);
  try {
    for (const file of department.worktreeFiles) {
      await copyWorktreeFile(department.path, directory, file);
    }
  } catch (error) {
    await remove();
    throw error;
  }
  return { directory, remove };
}
