import { execFile } from 'node:child_process';
import { tmpdir } from 'node:os';

const TIMEOUT_MS = 10_000;
const MAX_BUFFER = 10 * 1024 * 1024;

export function runAgentsCli(claudePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      claudePath,
      ['agents', '--json', '--all'],
      { shell: false, windowsHide: true, timeout: TIMEOUT_MS, maxBuffer: MAX_BUFFER },
      (error, stdout) => (error ? reject(error) : resolve(stdout)),
    );
  });
}

export const LAUNCH_TIMEOUT_MS = 20_000;

export function runClaudeLaunch(claudePath: string, cwd: string, args: readonly string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      claudePath,
      [...args],
      { shell: false, windowsHide: true, timeout: LAUNCH_TIMEOUT_MS, maxBuffer: MAX_BUFFER, cwd },
      (error, stdout, stderr) => (error ? reject(Object.assign(error, { stderr })) : resolve(stdout)),
    );
  });
}

export const BOSS_TIMEOUT_MS = 30_000;

export function runBossCli(claudePath: string, args: readonly string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      claudePath,
      [...args],
      { shell: false, windowsHide: true, timeout: BOSS_TIMEOUT_MS, maxBuffer: MAX_BUFFER, cwd: tmpdir() },
      (error, stdout) => (error ? reject(error) : resolve(stdout)),
    );
  });
}
