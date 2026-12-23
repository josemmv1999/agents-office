# agent-office · Phase 2 specification

21/12/2026 · Draft. Phases 1 and 1b (`docs/spec-phase-1.md`, `docs/spec-phase-1b.md`) still apply; where they disagree,
this file wins.

## Goal and scope

Phase 2 ("Send") stops the office from being read only:

- **Send**: I tap a room and write a task. The floor's boss suggests Opus or DeepSeek, I confirm or change it, and an agent
  starts in that project.
- **Stop**: a button on an agent that is working or waiting, with confirmation.

Out of scope: reading what an agent answers and replying to it (phase 4), approving permissions, queues, scheduled tasks
and choosing a branch.

## Closed decisions

| Topic | Decision | Consequence |
| --- | --- | --- |
| Where DeepSeek can work | In every room | No setting per department. The code of any project can go to a third party |
| Who decides the engine | The boss suggests; the person always confirms or changes it | Nothing is launched from a suggestion alone |
| Boss | Opus, one short query without tools or project files | It takes about 2 s and uses a little of the Claude quota |
| Delivery | A commit on its own branch, pushed, and a draft PR | Sending the task is my OK for that commit, push and PR. Never on `main`, never a merge |
| Projects with their own delivery | Their instructions win | In agents-office, DeepSeek still goes through the automatic review |
| Folder without git | The agent works in the folder itself, without a branch or PR | The web warns before sending |
| Claude permissions | The ones each project already has; no permission flag is passed | If it asks for one, the agent stays `blocked` until I enter the session on the PC |
| Stop | Claude and OpenCode agents, whoever started them | The conversation and the changes are kept |

## What the CLIs do

Checked on 21/12/2026 with Claude Code 2.1.347 and OpenCode 2.5.1, against their documentation and with test sessions.

### Claude Code

- `claude --bg --name=<name> --model opus --append-system-prompt <text> -- <task>` returns in about 1 s and prints
  `backgrounded · <id> · <name>`. After `--`, a task that starts with `-` is text, not an option.
- Before editing, the session moves to its own worktree in `.claude/worktrees/`, created from the remote's default branch
  (`worktree.baseRef: "fresh"`). It does not touch what is open in the project folder. Outside git there is no worktree.
- In a folder that was never trusted it fails with `Workspace not trusted`.
- `claude stop <id>` stops it and `claude agents --json --all` then says `stopped`. An unknown id exits with code 1.
- The boss: `claude -p --safe-mode --tools "" --no-session-persistence --output-format json --json-schema <schema>`
  answers with the level and the reason in `structured_output`. `--safe-mode` leaves out every `CLAUDE.md`, so the boss
  sees only the task.

### OpenCode

All through `opencode api`, as in phase 1b. The task travels inside the JSON of `--data`, so it is never an option.

- `POST /api/session` with `{ title, model: { providerID, id }, location: { directory } }` → `{ data: { id } }`.
- `POST /api/session/{id}/prompt` with `{ text }` returns once the message is queued (about 1 s), not when it finishes.
- `POST /api/session/{id}/interrupt` → `{ interrupted: boolean }`; the session's `outcome` becomes `interrupted`.
- It does not create a worktree: agent-server does.

By default OpenCode runs commands without asking, except reading `.env` files. It is the policy it already has today;
agent-server neither passes `--auto` nor changes it.

## Shared contract (additive)

```typescript
export interface Department { id: string; name: string; isGitRepo: boolean }

export interface SuggestionRequest { task: string }
export interface Suggestion {
  engine: AgentEngine;
  source: 'rule' | 'boss';
  reason: string | null;    // the boss's own words; null with a rule
}

export interface TaskRequest {
  requestId: string;        // UUID made by the web, one per task
  departmentId: string;
  engine: AgentEngine;
  task: string;             // 1 to 4000 characters once trimmed
}
export interface TaskResponse { agentId: string }

export interface ApiError {
  error: 'cli' | 'pc-offline' | 'origin' | 'not-found' | 'wake' | 'invalid' | 'untrusted' | 'launch' | 'stop';
}
```

### Endpoints

agent-server answers them and the gateway forwards them with the same path.

| Method and path | Response | Errors |
| --- | --- | --- |
| `POST /api/suggestions` | `200 Suggestion` | `400 invalid`, `502 cli` |
| `POST /api/tasks` | `202 TaskResponse` | `400 invalid`, `404 not-found` (room), `409 untrusted`, `502 launch` |
| `POST /api/agents/{id}/stop` | `204` | `404 not-found`, `502 stop` |

All of them also answer `403 origin`, and the gateway, `503 pc-offline`.

## Security

The phase 1 rules do not change. Phase 2 adds:

1. **The ACL is a requirement.** Until now a device on the tailnet could only look; now it could start agents. Phase 2 is
   not installed until the ACL is in place and tested: only the Raspberry reaches the PC, and only my devices reach the
   gateway.
2. A `POST` needs a valid `Origin` in both servers. The gateway forwards the browser's `Origin` after checking it.
3. The body is JSON (`content-type: application/json`), at most 32 KB, read as `unknown` and validated with type guards.
   The web sends the department id, never a path, a model, an agent name or an option.
4. The engine becomes a model in a constant in the code: `opus` or `opencode-go/deepseek-v4.1-flash`.
5. The task is always one argument of `execFile` with `shell: false`: after `--` in Claude, inside the JSON in OpenCode.
   Null characters are rejected.
6. An id is stopped only if it is in the current snapshot as `working` or `blocked`. Before it goes into the arguments it
   must match `^[0-9a-f]{8}$` (Claude) or `^ses_[A-Za-z0-9]+$` (OpenCode).
7. The task text and the CLI output are neither logged nor returned in an error.

## agent-server (PC)

### Suggestion

1. **Fixed rules first.** If the task names security or architecture, the answer is Opus with `source: 'rule'` and the
   boss is not asked. The words are a constant in the code, in Spanish and English, compared as whole words without accents or
   case: security, permission, password, credential, token, authentication, login, architecture, migration, refactor.
2. **The boss.** It receives only the task and a constant prompt: neither model names nor who will review it. It answers
   `simple` or `complex` with a reason of at most 15 words in Spanish. `complex` includes changes that cross several parts
   of the project.
3. **The code maps it**: `simple` → `opencode`, `complex` → `claude`.
4. The call runs in the system's temporary folder, with a 30 s timeout. The output is validated with type guards. Any
   failure is `502 cli`: the web then lets me choose without a suggestion.

### Launch

1. **Name**: the first line of the task, without control characters or leading dashes, cut to 60 characters.
2. **Repeated requests**: the promise is kept by `requestId` before the first `await`. The same id gets the same answer
   and starts a single agent, also when the phone loses the connection and sends it again. A failed one is forgotten, so
   it can be retried; a successful one is forgotten after 10 minutes.
3. **Delivery instructions**, a constant in the code. In Claude they go in `--append-system-prompt`; in OpenCode, after
   the task:

   > The person who sent this task approves its commit, push and pull request. If the project's instructions say how to
   > deliver the work, follow them. Otherwise: name the branch following the project's conventions, commit, push it and
   > open a draft pull request. Never commit to the default branch, never force-push and never merge.

   Without git: "This folder is not a git repository: change the files in place."
4. **Claude**: `execFile` in the department's folder, 20 s timeout. The id is read from the output with a regular
   expression. `Workspace not trusted` becomes `409 untrusted`; any other failure is `502 launch`.
5. **OpenCode**, in a git repository:
   1. `git fetch origin` (20 s timeout). If it fails, it is logged and the last known remote branch is used.
   2. `git worktree add --no-track -b task/<date>-<4 characters> <worktreesPath>/<date>-<4 characters> origin/HEAD`.
   3. The files in `worktreeFiles` are copied from the project folder: they are the ignored ones that git does not bring.
   4. The session is created in that folder and receives the prompt.

   Without git, only step 4, in the department's folder. If a step fails, the answer is `502 launch` and the worktree just
   created is removed, unless the session already exists.
6. After a launch or a stop, the 3 s cache is dropped and the office is queried again. This also asks Windows not to
   suspend without waiting for the 30 s query.

### Local configuration

- `worktreesPath` is optional and defaults to `<path>-wt`. It no longer has to exist: it is created when needed.
- `worktreeFiles`, optional: relative paths, inside the department's folder, with no `..`.
- `isGitRepo` is not configured: it is read at startup (`.git` exists in the folder).

Vitest tests: each rule word and a task without any; the boss's three failures (no answer, timeout, invalid answer); that
its arguments carry no model names besides `--model`; body too long, not JSON, wrong type and empty task; a task that
starts with `-`; unknown room; two requests at the same time with the same `requestId`; retry after a failure; untrusted
folder; the exact arguments of each CLI; fetch failing; worktree cleanup; a folder without git; `worktreeFiles` outside the
folder; stopping an unknown, a finished and a malformed id.

## gateway (Raspberry)

- It forwards the three `POST` with the checked `Origin`, only to those exact paths, and validates the answer with
  type guards.
- Timeouts above the inner ones: suggestion 40 s, launch 90 s, stop 20 s.
- `503 pc-offline` only if the PC could not be reached. If a launch times out, the answer is `502 launch`: the agent may
  have started.

Vitest tests: `POST` without `Origin` and with a foreign one, body limit, the three network failures and each error code.

## web (Angular 22)

### Sending a task

Each room has a "Nueva tarea" button. It opens a panel with the room's name:

1. **Write**: a text box with its character count. Main button: "Preguntar al jefe".
2. **Choose**: the boss with a speech bubble. With `source: 'boss'` it shows the reason; with `source: 'rule'`, a translated
   text ("Toca seguridad o arquitectura: mejor Opus"). Below, Opus and DeepSeek as two options, with the suggested one
   selected. Main button: "Mandar".
3. **Sent**: the panel closes and the agent appears at its desk with the next query.

- If the boss does not answer, both options appear with none selected and the panel says so.
- Changing the text after the suggestion goes back to step 1.
- In a room without git, step 2 warns that the files are changed in place.
- An error keeps the text and the panel. `untrusted` explains that `claude` must be opened once in that folder on the PC.
  `launch` asks to look at the office before trying again. Trying again with the same task keeps the `requestId`.
- With the PC asleep there are no rooms, so nothing can be sent: it has to be woken first.

### Stopping an agent

An agent that is `working` or `blocked` has a "Parar" button under its state. It opens a confirmation with
the agent's name. Finished ones do not have it.

### Store and components

- `OfficeStore`: `isSuggesting`, `isLaunching`, `isStopping`, and `error` gains `'suggesting' | 'launching' | 'untrusted' |
  'stopping'`. The open panel (`taskDepartmentId`), the suggestion and the agent to stop (`agentToStopId`) live in the store.
- The form is a Signal Form, inside its component. One reusable `ModalComponent`, as in the global conventions, for the
  panel and the confirmation. It uses the native `<dialog>`: focus and the Escape key work without code.
- After sending or stopping, the office is queried at once instead of waiting for the polling.
- On the phone the panel takes the whole width and the buttons stay visible with the keyboard open.

Vitest tests: each step of the panel, suggestion failing, suggested option preselected and changed, same `requestId` on a
retry and a new one for another task, each error, and stop with its confirmation.

## Visual design (added to `design/`)

- Panel and confirmation in the style of the kit: a sheet of paper on a clipboard, no white cards or rounded corners.
- The boss's bust (`boss-bust.svg`) with a square speech bubble, and a waiting pose while it thinks.
- "Nueva tarea" button in the room's sign and "Parar" button on the desk, both readable in the seven floor styles.
- Icons `add`, `send` and `stop` in `web/public/icons/`, if they do not exist.

## PR breakdown

At most 400 lines each, tests included, in this order. 2-6 can go at any moment before 2-8.

| No. | Part | What it includes | Who |
| --- | --- | --- | --- |
| 2-1 | shared + agent-server | Suggestion contract, body reading, rules, boss and `POST /api/suggestions` | DeepSeek |
| 2-2a | shared + agent-server | Task contract, `isGitRepo`, repeated requests and Claude launch | DeepSeek |
| 2-2b | agent-server | Office refresh, launcher wiring and `POST /api/tasks` | DeepSeek |
| 2-3a | agent-server | `worktreesPath` and `worktreeFiles` in config and the worktree module | DeepSeek |
| 2-3b | agent-server | OpenCode launch, using a worktree | DeepSeek |
| 2-4 | agent-server | Stop for both engines | DeepSeek |
| 2-5 | gateway | The three `POST` forwarded | DeepSeek |
| 2-6 | design | Panel, speech bubble, buttons and preview | Opus |
| 2-7 | web | API calls and store: suggest, send and stop | DeepSeek |
| 2-8 | web | `ModalComponent` and the task panel | DeepSeek |
| 2-9 | web | Stop button and its confirmation | DeepSeek |

2-1 to 2-5 are sensitive: they start processes from a web request. Besides the automatic review, Opus reads each diff
against the "Security" section before I merge it.

## Installation

- [ ] Tailscale ACL in place and tested (requirement, see "Security").
- [ ] The web's address on the tailnet in `allowedOrigins` of agent-server, besides the local one.
- [ ] `claude` opened once, accepting the folder, in each project where it was never used.
- [ ] `worktreeFiles` of agents-office: its instructions and the review plugin, which git ignores.
- [ ] First real task with each engine in a project of low risk, checking the branch and the draft PR.
