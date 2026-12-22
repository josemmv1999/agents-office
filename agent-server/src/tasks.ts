import type { TaskRequest, TaskResponse } from '@agent-office/shared';
import { runClaudeLaunch } from './cli.ts';
import type { FloorConfig } from './config.ts';
import { isRecord } from './guards.ts';

const NAME_MAX_LENGTH = 60;
const REQUEST_TTL_MS = 10 * 60_000;
const CLAUDE_MODEL = 'opus';
const UNTRUSTED_ERROR = 'Workspace not trusted';
const GIT_DELIVERY_PROMPT =
  "The person who sent this task approves its commit, push and pull request. If the project's " +
  'instructions say how to deliver the work, follow them. Otherwise: name the branch following ' +
  "the project's conventions, commit, push it and open a draft pull request. Never commit to " +
  'the default branch, never force-push and never merge.';
const NO_GIT_DELIVERY_PROMPT = 'This folder is not a git repository: change the files in place.';

export function agentName(task: string): string {
  const line = (task.split(/\r?\n/)[0] ?? '').replace(/\p{Cc}/gu, '').replace(/^[-\s]+/, '');
  return line.slice(0, NAME_MAX_LENGTH) || 'task';
}

export function parseLaunchedId(stdout: string): string {
  const match = /backgrounded · ([0-9a-f]{8})\b/.exec(stdout);
  if (match === null) throw new Error('Missing launched agent id');
  return match[1];
}

export function claudeLaunchArgs(name: string, task: string, isGitRepo: boolean): string[] {
  const prompt = isGitRepo ? GIT_DELIVERY_PROMPT : NO_GIT_DELIVERY_PROMPT;
  return ['--bg', `--name=${name}`, '--model', CLAUDE_MODEL, '--append-system-prompt', prompt, '--', task];
}

export type TaskErrorCode = 'not-found' | 'untrusted' | 'launch';
export class TaskError extends Error {
  readonly code: TaskErrorCode;
  constructor(code: TaskErrorCode) {
    super(code);
    this.code = code;
  }
}

export type TaskRunner = (claudePath: string, cwd: string, args: readonly string[]) => Promise<string>;
export interface TaskLauncherOptions {
  claudePath: string;
  floors: readonly FloorConfig[];
  run?: TaskRunner;
  now?: () => number;
  onLaunched: () => void;
}
export interface TaskLauncher { launch(request: TaskRequest): Promise<TaskResponse>; }

function hasUntrustedStderr(error: unknown): boolean {
  return isRecord(error) && typeof error.stderr === 'string' && error.stderr.includes(UNTRUSTED_ERROR);
}

export function createTaskLauncher(options: TaskLauncherOptions): TaskLauncher {
  const { claudePath, floors, run = runClaudeLaunch, now = Date.now, onLaunched } = options;
  const entries = new Map<string, { promise: Promise<TaskResponse>; expiresAt: number }>();
  async function execute(request: TaskRequest): Promise<TaskResponse> {
    const department = floors.flatMap((floor) => floor.departments)
      .find((candidate) => candidate.id === request.departmentId);
    if (department === undefined) throw new TaskError('not-found');
    if (request.engine === 'opencode') throw new TaskError('launch');
    const args = claudeLaunchArgs(agentName(request.task), request.task, department.isGitRepo);
    const launched = run(claudePath, department.path, args).then(parseLaunchedId);
    const agentId = await launched.catch((error: unknown) => {
      throw new TaskError(hasUntrustedStderr(error) ? 'untrusted' : 'launch');
    });
    try {
      onLaunched();
    } catch {
      // The agent already started: keep the successful launch.
    }
    return { agentId };
  }
  function launch(request: TaskRequest): Promise<TaskResponse> {
    const time = now();
    entries.forEach((entry, id) => {
      if (time >= entry.expiresAt) entries.delete(id);
    });
    const existing = entries.get(request.requestId);
    if (existing !== undefined) return existing.promise;
    const entry = { promise: execute(request), expiresAt: Number.POSITIVE_INFINITY };
    entry.promise = entry.promise.then(
      (response) => {
        entry.expiresAt = now() + REQUEST_TTL_MS;
        return response;
      },
      (error: unknown) => {
        entries.delete(request.requestId);
        throw error;
      },
    );
    entries.set(request.requestId, entry);
    return entry.promise;
  }
  return { launch };
}
