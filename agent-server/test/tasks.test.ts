import type { TaskRequest } from '@agent-office/shared';
import { describe, expect, it } from 'vitest';
import type { FloorConfig } from '../src/config.ts';
import {
  agentName, claudeLaunchArgs, createTaskLauncher, parseLaunchedId,
  type TaskLauncherOptions, type TaskRunner,
} from '../src/tasks.ts';
const REAL_OUTPUT = 'Starting background service…\nbackgrounded · d835bca8 · prueba fase 2\n' +
  '  claude agents             list sessions\n';
const NO_HEADER_OUTPUT = 'backgrounded · d835bca8 · prueba fase 2\n  claude agents             list sessions\n';
const UNTRUSTED = 'Workspace not trusted. Run `claude` in <folder> once and accept the trust prompt, then retry.';
const GIT_PROMPT =
  "The person who sent this task approves its commit, push and pull request. If the project's " +
  'instructions say how to deliver the work, follow them. Otherwise: name the branch following ' +
  "the project's conventions, commit, push it and open a draft pull request. Never commit to " +
  'the default branch, never force-push and never merge.';
const NO_GIT_PROMPT = 'This folder is not a git repository: change the files in place.';
const TASK: TaskRequest = {
  requestId: '123e4567-e89b-12d3-a456-426614174000', departmentId: 'web', engine: 'claude', task: 'Cambia el color',
};
const floors: FloorConfig[] = [{ id: 'f', name: 'Floor', style: 'office',
  departments: [{
    id: 'web', name: 'Web', isGitRepo: true, path: 'C:\\projects\\web',
    worktreesPath: 'C:\\projects\\web-wt', worktreeFiles: [],
  }] }];
function capture(reply = REAL_OUTPUT) {
  const calls: { claudePath: string; cwd: string; args: readonly string[] }[] = [];
  const run: TaskRunner = async (claudePath, cwd, args) => { calls.push({ claudePath, cwd, args }); return reply; };
  return { calls, run };
}
function makeLauncher(run: TaskRunner, extra: Partial<Pick<TaskLauncherOptions, 'now' | 'onLaunched'>> = {}) {
  return createTaskLauncher({ claudePath: 'claude.exe', floors, run, onLaunched: () => {}, ...extra });
}
const failing = (stderr: string): TaskRunner => async () => {
  throw Object.assign(new Error('failed'), { stderr });
};
const expectCode = (promise: Promise<unknown>, code: string) => expect(promise).rejects.toMatchObject({ code });
const expectedArgs = (prompt: string) => [
  '--bg', '--name=nombre', '--model', 'opus', '--append-system-prompt', prompt, '--', 'Tarea',
];
describe('tasks', () => {
  it('agentName removes control characters', () => expect(agentName('hola\u0007mundo')).toBe('holamundo'));
  it('agentName removes leading dashes and spaces', () => expect(agentName('  --- tarea')).toBe('tarea'));
  it('agentName cuts to 60 characters', () => expect(agentName('a'.repeat(70))).toBe('a'.repeat(60)));
  it('agentName uses only the first line', () => expect(agentName('primera\nsegunda')).toBe('primera'));
  it('agentName falls back to task when empty', () => expect(agentName('   ')).toBe('task'));
  it('parseLaunchedId reads the id with the first line', () => expect(parseLaunchedId(REAL_OUTPUT)).toBe('d835bca8'));
  it('parseLaunchedId reads the id without the first line', () =>
    expect(parseLaunchedId(NO_HEADER_OUTPUT)).toBe('d835bca8'));
  it('parseLaunchedId throws without an id', () => expect(() => parseLaunchedId('no id')).toThrow());
  it('claudeLaunchArgs passes the exact git arguments in order', () =>
    expect(claudeLaunchArgs('nombre', 'Tarea', true)).toEqual(expectedArgs(GIT_PROMPT)));
  it('claudeLaunchArgs uses the no-git delivery text', () =>
    expect(claudeLaunchArgs('nombre', 'Tarea', false)).toEqual(expectedArgs(NO_GIT_PROMPT)));
  it('claudeLaunchArgs keeps a dash task after --', () =>
    expect(claudeLaunchArgs('nombre', '--help', true).slice(-2)).toEqual(['--', '--help']));
  it('runs the CLI in the department folder with the expected arguments', async () => {
    const { calls, run } = capture();
    await makeLauncher(run).launch(TASK);
    expect(calls).toEqual([{ claudePath: 'claude.exe', cwd: 'C:\\projects\\web',
      args: claudeLaunchArgs('Cambia el color', 'Cambia el color', true) }]);
  });
  it('rejects an unknown department without calling the runner', async () => {
    const { calls, run } = capture();
    await expectCode(makeLauncher(run).launch({ ...TASK, departmentId: 'missing' }), 'not-found');
    expect(calls).toEqual([]);
  });
  it('maps Workspace not trusted stderr to untrusted', () =>
    expectCode(makeLauncher(failing(UNTRUSTED)).launch(TASK), 'untrusted'));
  it('maps another runner failure to launch', () =>
    expectCode(makeLauncher(failing('other')).launch(TASK), 'launch'));
  it('maps an output without id to launch', () =>
    expectCode(makeLauncher(capture('sin id').run).launch(TASK), 'launch'));
  it('shares one runner call and answer for concurrent requests with the same id', async () => {
    let release: (value: string) => void = () => {};
    let calls = 0;
    const run: TaskRunner = () => { calls += 1; return new Promise((resolve) => { release = resolve; }); };
    const launcher = makeLauncher(run);
    const pending = [launcher.launch(TASK), launcher.launch(TASK)];
    release(REAL_OUTPUT);
    expect(await Promise.all(pending)).toEqual([{ agentId: 'd835bca8' }, { agentId: 'd835bca8' }]);
    expect(calls).toBe(1);
  });
  it('retries the runner for the same id after a failure', async () => {
    let calls = 0;
    const run: TaskRunner = async () => {
      calls += 1;
      if (calls === 1) throw new Error('boom');
      return REAL_OUTPUT;
    };
    const launcher = makeLauncher(run);
    await expectCode(launcher.launch(TASK), 'launch');
    await expect(launcher.launch(TASK)).resolves.toEqual({ agentId: 'd835bca8' });
    expect(calls).toBe(2);
  });
  it('calls the runner again for the same id after 10 minutes', async () => {
    let time = 1000;
    const { calls, run } = capture();
    const launcher = makeLauncher(run, { now: () => time });
    await launcher.launch(TASK);
    time += 10 * 60_000;
    await launcher.launch(TASK);
    expect(calls).toHaveLength(2);
  });
  it('keeps the answer for the same id before 10 minutes', async () => {
    let time = 1000;
    const { calls, run } = capture();
    const launcher = makeLauncher(run, { now: () => time });
    const first = await launcher.launch(TASK);
    time += 10 * 60_000 - 1;
    await expect(launcher.launch(TASK)).resolves.toEqual(first);
    expect(calls).toHaveLength(1);
  });
  it('calls onLaunched after a successful launch', async () => {
    let launched = 0;
    await makeLauncher(capture().run, { onLaunched: () => { launched += 1; } }).launch(TASK);
    expect(launched).toBe(1);
  });
  it('keeps the launch when onLaunched fails', async () => {
    const { calls, run } = capture();
    const launcher = makeLauncher(run, { onLaunched: () => { throw new Error('boom'); } });
    await expect(launcher.launch(TASK)).resolves.toEqual({ agentId: 'd835bca8' });
    await expect(launcher.launch(TASK)).resolves.toEqual({ agentId: 'd835bca8' });
    expect(calls).toHaveLength(1);
  });
  it('does not call onLaunched after a failure', async () => {
    let launched = 0;
    const launcher = makeLauncher(failing('other'), { onLaunched: () => { launched += 1; } });
    await expectCode(launcher.launch(TASK), 'launch');
    expect(launched).toBe(0);
  });
  it('rejects opencode without calling the runner', async () => {
    const { calls, run } = capture();
    await expectCode(makeLauncher(run).launch({ ...TASK, engine: 'opencode' }), 'launch');
    expect(calls).toEqual([]);
  });
});
