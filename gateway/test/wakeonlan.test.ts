import { ChildProcess, execFile } from 'node:child_process';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sendWakePacket, WAKE_TIMEOUT_MS } from '../src/wakeonlan.ts';

vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>();
  return { ...actual, execFile: vi.fn() };
});
const execFileMock = vi.mocked(execFile);
const MAC = 'aa:bb:cc:dd:ee:ff';

beforeEach(() => {
  execFileMock.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('sendWakePacket', () => {
  it('runs wakeonlan with the MAC, no shell and a timeout', async () => {
    let calledFile = '';
    let calledArgs: unknown;
    let calledOptions: unknown;
    execFileMock.mockImplementation((file, args, options, callback) => {
      calledFile = file;
      calledArgs = args;
      calledOptions = options;
      callback?.(null, '', '');
      return new ChildProcess();
    });
    await sendWakePacket(MAC);
    expect(calledFile).toBe('wakeonlan');
    expect(calledArgs).toEqual([MAC]);
    expect(calledOptions).toMatchObject({ shell: false, timeout: WAKE_TIMEOUT_MS });
  });
  it('rejects when wakeonlan fails', async () => {
    const failure = Object.assign(new Error('not found'), { code: 'ENOENT', cmd: 'wakeonlan' });
    execFileMock.mockImplementation((_file, _args, _options, callback) => {
      callback?.(failure, '', '');
      return new ChildProcess();
    });
    await expect(sendWakePacket(MAC)).rejects.toThrow('not found');
  });
  it('rejects when wakeonlan exceeds its timeout', async () => {
    vi.useFakeTimers();
    const timeout = Object.assign(new Error('Timed out'), {
      killed: true,
      code: 'ETIMEDOUT',
      cmd: 'wakeonlan',
    });
    execFileMock.mockImplementation((_file, _args, _options, callback) => {
      setTimeout(() => callback?.(timeout, '', ''), WAKE_TIMEOUT_MS);
      return new ChildProcess();
    });
    const promise = sendWakePacket(MAC);
    const assertion = expect(promise).rejects.toThrow('Timed out');
    vi.advanceTimersByTime(WAKE_TIMEOUT_MS);
    await assertion;
  });
});
