import { spawn } from 'node:child_process';
import type { Agent, Review, ReviewPhase } from '@agent-office/shared';

const READY_TIMEOUT_MS = 10_000;
const AWAKE_REVIEW_PHASES: readonly ReviewPhase[] = ['checks', 'reviewing'];
const KEEP_AWAKE_SCRIPT = [
  `$ErrorActionPreference = 'Stop';`,
  `Add-Type -Namespace AgentOffice -Name Power -MemberDefinition`,
  `'[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint esFlags);';`,
  `if ([AgentOffice.Power]::SetThreadExecutionState([uint32]'0x80000001') -eq 0) { exit 1 };`,
  `[Console]::Out.WriteLine('ready'); [void][Console]::In.ReadToEnd()`,
].join(' ');
const POWERSHELL_ARGS = ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', KEEP_AWAKE_SCRIPT];

export interface KeepAwakeProcess {
  stdin: {
    end(): void;
    on(event: 'error', listener: (error: Error) => void): unknown;
  };
  onStdout(listener: (chunk: string) => void): void;
  onExit(listener: () => void): void;
  onError(listener: (error: Error) => void): void;
  kill(): void;
}
export interface KeepAwake {
  update(agents: readonly Agent[], reviews?: readonly Review[]): void;
}
export interface KeepAwakeOptions {
  platform?: NodeJS.Platform;
  startProcess?: () => KeepAwakeProcess;
  log?: (message: string) => void;
}
interface ActiveProcess {
  process: KeepAwakeProcess;
  ready: boolean;
  stopping: boolean;
  output: string;
  timer: ReturnType<typeof setTimeout> | null;
}
function startPowerShell(): KeepAwakeProcess {
  const child = spawn('powershell.exe', POWERSHELL_ARGS, { shell: false, windowsHide: true });
  child.stderr.resume();
  return {
    stdin: child.stdin,
    onStdout: (listener) => child.stdout.on('data', (chunk: Buffer) => listener(chunk.toString('utf8'))),
    onExit: (listener) => child.once('exit', () => listener()),
    onError: (listener) => child.once('error', listener),
    kill: () => {
      child.kill();
    },
  };
}
export function createKeepAwake(options: KeepAwakeOptions = {}): KeepAwake {
  const { platform = process.platform, startProcess = startPowerShell, log = console.error } = options;
  if (platform !== 'win32') return { update: () => {} };

  let active: ActiveProcess | null = null;

  function clearTimer(current: ActiveProcess): void {
    if (current.timer !== null) clearTimeout(current.timer);
  }
  function handleExit(current: ActiveProcess): void {
    if (active !== current) return;
    clearTimer(current);
    active = null;
    if (!current.stopping) log('Keep-awake process exited unexpectedly');
  }
  function handleError(current: ActiveProcess, error: Error): void {
    if (active !== current) return;
    clearTimer(current);
    active = null;
    log(`Keep-awake process error: ${error.message}`);
  }
  function handleTimeout(current: ActiveProcess): void {
    if (active !== current || current.ready) return;
    current.stopping = true;
    log('Keep-awake process did not become ready');
    current.process.kill();
  }
  function start(): void {
    const child = startProcess();
    const current: ActiveProcess = { process: child, ready: false, stopping: false, output: '', timer: null };
    active = current;
    child.stdin.on('error', () => {});
    current.timer = setTimeout(() => handleTimeout(current), READY_TIMEOUT_MS);
    child.onStdout((chunk) => {
      if (active !== current || current.ready) return;
      current.output += chunk;
      if (current.output.includes('ready')) {
        current.ready = true;
        clearTimer(current);
      }
    });
    child.onExit(() => handleExit(current));
    child.onError((error) => handleError(current, error));
  }
  function stop(): void {
    if (active === null || active.stopping) return;
    active.stopping = true;
    clearTimer(active);
    active.process.stdin.end();
  }
  function update(agents: readonly Agent[], reviews: readonly Review[] = []): void {
    const isWorking =
      agents.some((agent) => agent.state === 'working') ||
      reviews.some((review) => AWAKE_REVIEW_PHASES.includes(review.phase));
    if (isWorking) {
      if (active === null) start();
    } else stop();
  }
  return { update };
}
