import { ChildProcess, execFile } from 'node:child_process';
import { tmpdir } from 'node:os';
import { expect, it, vi } from 'vitest';
import { askBoss } from '../src/boss.ts';
import { BOSS_TIMEOUT_MS, LAUNCH_TIMEOUT_MS, runAgentsCli, runBossCli, runClaudeLaunch } from '../src/cli.ts';

vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>();
  return { ...actual, execFile: vi.fn() };
});

it('lists the agents with no shell and no visible console', async () => {
  const execFileMock = vi.mocked(execFile).mockImplementation((_file, _args, _options, callback) => {
    callback?.(null, '[]', '');
    return new ChildProcess();
  });
  await expect(runAgentsCli('claude.exe')).resolves.toBe('[]');
  const [file, args, options] = execFileMock.mock.calls[0];
  expect(file).toBe('claude.exe');
  expect(args).toEqual(['agents', '--json', '--all']);
  expect(options).toMatchObject({ shell: false, windowsHide: true });
});

it('runs the boss with fixed options, a timeout and the temp folder', async () => {
  const execFileMock = vi.mocked(execFile).mockImplementation((_file, _args, _options, callback) => {
    callback?.(null, 'ok', '');
    return new ChildProcess();
  });
  await expect(runBossCli('claude.exe', ['-p', 'Tarea'])).resolves.toBe('ok');
  const [file, args, options] = execFileMock.mock.calls[0];
  expect(file).toBe('claude.exe');
  expect(args).toEqual(['-p', 'Tarea']);
  expect(options).toMatchObject({
    shell: false, windowsHide: true, timeout: BOSS_TIMEOUT_MS, maxBuffer: 10 * 1024 * 1024, cwd: tmpdir(),
  });
});

it('rejects when the boss does not answer', async () => {
  const failure = Object.assign(new Error('not found'), { code: 'ENOENT' });
  vi.mocked(execFile).mockImplementation((_file, _args, _options, callback) => {
    callback?.(failure, '', '');
    return new ChildProcess();
  });
  await expect(runBossCli('claude.exe', ['-p'])).rejects.toThrow('not found');
});

it('rejects when the boss exceeds its timeout', async () => {
  vi.useFakeTimers();
  const timeout = Object.assign(new Error('Timed out'), { code: 'ETIMEDOUT' });
  vi.mocked(execFile).mockImplementation((_file, _args, _options, callback) => {
    setTimeout(() => callback?.(timeout, '', ''), BOSS_TIMEOUT_MS);
    return new ChildProcess();
  });
  const promise = runBossCli('claude.exe', ['-p']);
  const assertion = expect(promise).rejects.toThrow('Timed out');
  vi.advanceTimersByTime(BOSS_TIMEOUT_MS);
  await assertion;
  vi.useRealTimers();
});

it('rejects an invalid boss answer from the default runner', async () => {
  vi.mocked(execFile).mockImplementation((_file, _args, _options, callback) => {
    callback?.(null, 'not-json', '');
    return new ChildProcess();
  });
  await expect(askBoss('claude.exe', 'Tarea')).rejects.toThrow();
});

function runFailing(error: Error, stderr = ''): Promise<string> {
  vi.mocked(execFile).mockImplementation((_file, _args, _options, callback) => {
    callback?.(error, '', stderr);
    return new ChildProcess();
  });
  return runClaudeLaunch('claude.exe', 'C:\\web', ['--bg']);
}
it('launches with fixed options, a timeout and the department folder', async () => {
  const mock = vi.mocked(execFile).mockImplementation((_file, _args, _options, callback) => {
    callback?.(null, 'backgrounded · d835bca8 · name', '');
    return new ChildProcess();
  });
  await expect(runClaudeLaunch('claude.exe', 'C:\\web', ['--bg', '--', 'T'])).resolves.toContain('d835bca8');
  expect(mock.mock.calls[0][1]).toEqual(['--bg', '--', 'T']);
  expect(mock.mock.calls[0][2]).toMatchObject({
    shell: false, windowsHide: true, timeout: LAUNCH_TIMEOUT_MS, maxBuffer: 10 * 1024 * 1024, cwd: 'C:\\web',
  });
});

it('keeps stderr on a launch failure', () => {
  const failure = Object.assign(new Error('failed'), { code: 1 });
  return expect(runFailing(failure, 'Workspace not trusted')).rejects.toMatchObject({
    stderr: 'Workspace not trusted',
  });
});

it('rejects when the launch does not answer', () => {
  const failure = Object.assign(new Error('not found'), { code: 'ENOENT' });
  return expect(runFailing(failure)).rejects.toThrow('not found');
});

it('rejects when the launch exceeds its timeout', async () => {
  vi.useFakeTimers();
  const timeout = Object.assign(new Error('Timed out'), { code: 'ETIMEDOUT' });
  vi.mocked(execFile).mockImplementation((_file, _args, _options, callback) => {
    setTimeout(() => callback?.(timeout, '', ''), LAUNCH_TIMEOUT_MS);
    return new ChildProcess();
  });
  const assertion = expect(runClaudeLaunch('claude.exe', 'C:\\web', ['--bg'])).rejects.toThrow('Timed out');
  vi.advanceTimersByTime(LAUNCH_TIMEOUT_MS);
  await assertion;
  vi.useRealTimers();
});
