import { execFile } from 'node:child_process';
export const WAKE_TIMEOUT_MS = 5000;
export function sendWakePacket(mac: string): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile('wakeonlan', [mac], { shell: false, timeout: WAKE_TIMEOUT_MS }, (error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}
