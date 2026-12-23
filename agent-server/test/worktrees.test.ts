import { ChildProcess, execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DepartmentConfig } from '../src/config.ts';
import { createWorktree, runGit, worktreeName, type GitRunner } from '../src/worktrees.ts';
vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>();
  return { ...actual, execFile: vi.fn(actual.execFile) };
});
const DAY = new Date(2026, 11, 23, 12).getTime();
const NAME = '20261223-ab12';
interface GitCall { cwd: string; args: readonly string[]; timeoutMs: number }
it('pads the worktree name month and day', () => {
  expect(worktreeName(new Date(2026, 2, 4, 12).getTime(), '9f3a')).toBe('20260304-9f3a');
});
describe('createWorktree with a fake runner', () => {
  let root = '';
  beforeAll(() => { root = mkdtempSync(join(tmpdir(), 'agent-office-worktrees-fake-')); });
  afterAll(() => { rmSync(root, { recursive: true, force: true }); });
  function department(overrides: Partial<DepartmentConfig> = {}): DepartmentConfig {
    const base = { id: 'web', name: 'Web', isGitRepo: true, path: join(root, 'web') };
    return { ...base, worktreesPath: join(root, 'web-wt'), worktreeFiles: [], ...overrides };
  }
  function fakeRun(handler: (call: GitCall) => string | Promise<string> = () => '') {
    const calls: GitCall[] = [];
    const run: GitRunner = async (cwd, args, timeoutMs) => {
      calls.push({ cwd, args, timeoutMs });
      return handler({ cwd, args, timeoutMs });
    };
    return { run, calls };
  }
  it('fetches origin and adds the worktree with fixed arguments and timeouts', async () => {
    const web = department();
    const { run, calls } = fakeRun();
    const worktree = await createWorktree(web, { run, now: () => DAY, suffix: 'ab12' });
    const directory = join(web.worktreesPath, NAME);
    expect(worktree.directory).toBe(directory);
    const add = ['worktree', 'add', '--no-track', '-b', `task/${NAME}`, directory, 'origin/HEAD'];
    expect(calls).toEqual([
      { cwd: web.path, args: ['fetch', 'origin'], timeoutMs: 20_000 },
      { cwd: web.path, args: add, timeoutMs: 40_000 },
    ]);
  });
  it('logs a git fetch failure and still adds the worktree', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { run, calls } = fakeRun((call) => {
      if (call.args[0] === 'fetch') throw Object.assign(new Error('fetch failed'), { code: 128 });
      return '';
    });
    await createWorktree(department(), { run, now: () => DAY, suffix: 'ab12' });
    expect(calls.map((call) => call.args[0])).toEqual(['fetch', 'worktree']);
    expect(warn).toHaveBeenCalledWith('Git fetch failed: 128');
    warn.mockRestore();
  });
  it('throws the original error when adding the worktree fails', async () => {
    const failure = new Error('add failed');
    const { run, calls } = fakeRun((call) => {
      if (call.args[0] === 'worktree' && call.args[1] === 'add') throw failure;
      return '';
    });
    await expect(createWorktree(department(), { run, now: () => DAY, suffix: 'ab12' })).rejects.toBe(failure);
    expect(calls.map((call) => call.args.slice(0, 2))).toEqual([['fetch', 'origin'], ['worktree', 'add']]);
  });
  it('removes the worktree and the branch when copying a file fails', async () => {
    const web = department({ worktreeFiles: ['missing.txt'] });
    const { run, calls } = fakeRun();
    await expect(createWorktree(web, { run, now: () => DAY, suffix: 'ab12' })).rejects.toMatchObject({
      code: 'ENOENT',
    });
    const directory = join(web.worktreesPath, NAME);
    expect(calls.slice(2)).toEqual([
      { cwd: web.path, args: ['worktree', 'remove', '--force', directory], timeoutMs: 20_000 },
      { cwd: web.path, args: ['branch', '-D', `task/${NAME}`], timeoutMs: 20_000 },
    ]);
  });
  it('logs a cleanup failure without throwing or exposing paths', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const web = department();
    const failure = Object.assign(new Error(`failed at ${web.worktreesPath}`), { code: 1 });
    const { run } = fakeRun((call) => {
      if (call.args[0] === 'worktree' && call.args[1] === 'remove') throw failure;
      return '';
    });
    const worktree = await createWorktree(web, { run, now: () => DAY, suffix: 'ab12' });
    await expect(worktree.remove()).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith('Worktree cleanup failed: 1');
    warn.mockRestore();
  });
});
describe('createWorktree with real git', () => {
  let root = '';
  let clone = '';
  function git(cwd: string, args: string[]): string {
    return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe' });
  }
  function department(): DepartmentConfig {
    return {
      id: 'web', name: 'Web', isGitRepo: true, path: clone,
      worktreesPath: join(root, 'nested', 'worktrees'), worktreeFiles: ['ignored.txt', 'ignored-dir'],
    };
  }
  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'agent-office-worktrees-'));
    const origin = join(root, 'origin.git');
    clone = join(root, 'clone');
    git(root, ['init', '--bare', '--initial-branch=main', origin]);
    git(root, ['clone', origin, clone]);
    git(clone, ['config', 'user.name', 'Agent Office']);
    git(clone, ['config', 'user.email', 'agent-office@example.invalid']);
    writeFileSync(join(clone, '.gitignore'), 'ignored.txt\nignored-dir/\n');
    writeFileSync(join(clone, 'README.md'), 'main\n');
    writeFileSync(join(clone, 'ignored.txt'), 'ignored file\n');
    mkdirSync(join(clone, 'ignored-dir'));
    writeFileSync(join(clone, 'ignored-dir', 'secret.txt'), 'ignored folder\n');
    git(clone, ['add', '.gitignore', 'README.md']);
    git(clone, ['commit', '-m', 'Initial commit']);
    git(clone, ['push', '-u', 'origin', 'main']);
    git(clone, ['remote', 'set-head', 'origin', '-a']);
    git(clone, ['checkout', '-b', 'other']);
    writeFileSync(join(clone, 'other.txt'), 'other branch\n');
    git(clone, ['add', 'other.txt']);
    git(clone, ['commit', '-m', 'Other branch']);
  }, 20_000);
  afterAll(() => { rmSync(root, { recursive: true, force: true }); });
  it('creates the worktree from origin/HEAD with ignored files and removes it', async () => {
    const web = department();
    const worktree = await createWorktree(web, { now: () => DAY, suffix: 'beef' });
    expect(worktree.directory).toBe(join(web.worktreesPath, '20261223-beef'));
    expect(readFileSync(join(worktree.directory, 'README.md'), 'utf8').trim()).toBe('main');
    expect(existsSync(join(worktree.directory, 'other.txt'))).toBe(false);
    expect(readFileSync(join(worktree.directory, 'ignored.txt'), 'utf8')).toBe('ignored file\n');
    expect(readFileSync(join(worktree.directory, 'ignored-dir', 'secret.txt'), 'utf8')).toBe('ignored folder\n');
    expect(git(clone, ['branch', '--list', 'task/20261223-beef']).trim()).not.toBe('');
    await worktree.remove();
    expect(existsSync(worktree.directory)).toBe(false);
    expect(git(clone, ['branch', '--list', 'task/20261223-beef']).trim()).toBe('');
  }, 20_000);
});
describe('runGit', () => {
  beforeEach(() => { vi.mocked(execFile).mockClear(); });
  afterEach(() => { vi.useRealTimers(); });
  it('runs git with fixed options and rejects when git is missing', async () => {
    const failure = Object.assign(new Error('not found'), { code: 'ENOENT' });
    const mock = vi.mocked(execFile).mockImplementationOnce((_file, _args, _options, callback) => {
      callback?.(failure, '', '');
      return new ChildProcess();
    });
    await expect(runGit('C:\\web', ['status'], 5000)).rejects.toBe(failure);
    const [file, args, options] = mock.mock.calls[0];
    expect([file, args]).toEqual(['git', ['status']]);
    expect(options).toMatchObject({
      shell: false, windowsHide: true, timeout: 5000, maxBuffer: 10 * 1024 * 1024, cwd: 'C:\\web',
      env: expect.objectContaining({ GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' }),
    });
  });
  it('rejects when git exceeds its timeout', async () => {
    vi.useFakeTimers();
    const timeout = Object.assign(new Error('Timed out'), { code: 'ETIMEDOUT' });
    vi.mocked(execFile).mockImplementationOnce((_file, _args, _options, callback) => {
      setTimeout(() => callback?.(timeout, '', ''), 5000);
      return new ChildProcess();
    });
    const assertion = expect(runGit('C:\\web', ['status'], 5000)).rejects.toThrow('Timed out');
    vi.advanceTimersByTime(5000);
    await assertion;
  });
});
