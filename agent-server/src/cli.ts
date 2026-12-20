import { execFile } from 'node:child_process';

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
