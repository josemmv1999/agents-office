import type { Agent, Review } from '@agent-office/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createKeepAwake, type KeepAwakeProcess } from '../src/keep-awake.ts';

class FakeStdin {
  private listeners: ((error: Error) => void)[] = [];
  closed = false;
  end(): void {
    this.closed = true;
  }
  on(event: 'error', listener: (error: Error) => void): unknown {
    if (event === 'error') this.listeners.push(listener);
    return this;
  }
  emitError(error: Error): void {
    if (this.listeners.length === 0) throw error;
    this.listeners.forEach((listener) => listener(error));
  }
}

class FakeProcess implements KeepAwakeProcess {
  readonly stdin = new FakeStdin();
  stdout?: (chunk: string) => void;
  exit?: () => void;
  error?: (error: Error) => void;
  killed = false;
  get stdinClosed(): boolean {
    return this.stdin.closed;
  }
  onStdout(listener: (chunk: string) => void): void {
    this.stdout = listener;
  }
  onExit(listener: () => void): void {
    this.exit = listener;
  }
  onError(listener: (error: Error) => void): void {
    this.error = listener;
  }
  kill(): void {
    this.killed = true;
  }
  emitData(chunk: string): void {
    this.stdout?.(chunk);
  }
  emitExit(): void {
    this.exit?.();
  }
  emitError(message: string): void {
    this.error?.(new Error(message));
  }
  emitStdinError(message: string): void {
    this.stdin.emitError(new Error(message));
  }
}

function agent(state: Agent['state']): Agent {
  return { id: 'a', name: null, departmentId: 'web', engine: 'claude', state, waitingFor: null, startedAt: 1 };
}

function review(phase: Review['phase']): Review {
  return {
    id: 'web:feat/review',
    departmentId: 'web',
    branch: 'feat/review',
    round: 1,
    maxRounds: 3,
    phase,
    updatedAt: 1,
  };
}

function setup() {
  const processes: FakeProcess[] = [];
  const logs: string[] = [];
  const keepAwake = createKeepAwake({
    platform: 'win32',
    startProcess: () => {
      const process = new FakeProcess();
      processes.push(process);
      return process;
    },
    log: (message) => logs.push(message),
  });
  return { keepAwake, processes, logs };
}

afterEach(() => vi.useRealTimers());

describe('createKeepAwake', () => {
  it('does nothing outside Windows', () => {
    let started = 0;
    const keepAwake = createKeepAwake({
      platform: 'linux',
      startProcess: () => {
        started += 1;
        return new FakeProcess();
      },
    });
    keepAwake.update([agent('working')]);
    expect(started).toBe(0);
  });

  it('starts one child for working agents and ignores blocked ones', () => {
    const { keepAwake, processes, logs } = setup();
    keepAwake.update([agent('blocked')]);
    expect(processes).toHaveLength(0);
    keepAwake.update([agent('working')]);
    keepAwake.update([agent('working'), agent('blocked')]);
    expect(processes).toHaveLength(1);
    const [first] = processes;
    first.emitData('rea');
    first.emitData('dy\n');
    expect(first.stdinClosed).toBe(false);
    expect(logs).toEqual([]);
  });

  it('starts one child for an OpenCode working agent', () => {
    const { keepAwake, processes } = setup();
    keepAwake.update([{ ...agent('working'), engine: 'opencode' }]);
    expect(processes).toHaveLength(1);
  });

  it('starts one child for a review in checks', () => {
    const { keepAwake, processes } = setup();
    keepAwake.update([], [review('checks')]);
    expect(processes).toHaveLength(1);
  });

  it('starts one child for a review in reviewing', () => {
    const { keepAwake, processes } = setup();
    keepAwake.update([], [review('reviewing')]);
    expect(processes).toHaveLength(1);
  });

  it('does not start a child for a review in fixing', () => {
    const { keepAwake, processes } = setup();
    keepAwake.update([], [review('fixing')]);
    expect(processes).toHaveLength(0);
  });

  it('closes stdin when no agent is working and does not log it', () => {
    const { keepAwake, processes, logs } = setup();
    keepAwake.update([agent('working')]);
    const [first] = processes;
    first.emitData('ready\n');
    keepAwake.update([agent('blocked'), agent('done')]);
    expect(first.stdinClosed).toBe(true);
    expect(first.killed).toBe(false);
    first.emitExit();
    keepAwake.update([agent('done')]);
    expect(processes).toHaveLength(1);
    expect(logs).toEqual([]);
  });

  it('logs an unexpected exit and retries on the next update', () => {
    const { keepAwake, processes, logs } = setup();
    keepAwake.update([agent('working')]);
    processes[0].emitData('ready\n');
    processes[0].emitExit();
    expect(logs).toEqual(['Keep-awake process exited unexpectedly']);
    keepAwake.update([agent('working')]);
    expect(processes).toHaveLength(2);
    processes[1].emitData('ready\n');
  });

  it('kills a child that never writes ready and retries on the next update', () => {
    vi.useFakeTimers();
    const { keepAwake, processes, logs } = setup();
    keepAwake.update([agent('working')]);
    vi.advanceTimersByTime(10_000);
    expect(processes[0].killed).toBe(true);
    expect(logs).toEqual(['Keep-awake process did not become ready']);
    processes[0].emitExit();
    keepAwake.update([agent('working')]);
    expect(processes).toHaveLength(2);
    processes[1].emitData('ready\n');
  });

  it('logs a process error and retries on the next update', () => {
    const { keepAwake, processes, logs } = setup();
    keepAwake.update([agent('working')]);
    processes[0].emitError('spawn failed');
    expect(logs).toEqual(['Keep-awake process error: spawn failed']);
    keepAwake.update([agent('working')]);
    expect(processes).toHaveLength(2);
    processes[1].emitData('ready\n');
  });

  it('ignores stdin errors when closing a dead child', () => {
    const { keepAwake, processes, logs } = setup();
    keepAwake.update([agent('working')]);
    processes[0].emitData('ready\n');
    keepAwake.update([]);
    expect(processes[0].stdinClosed).toBe(true);
    expect(() => processes[0].emitStdinError('EPIPE')).not.toThrow();
    processes[0].emitExit();
    expect(logs).toEqual([]);
  });
});
