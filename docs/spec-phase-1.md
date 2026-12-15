# agent-office · Phase 1 specification

14/12/2026 · Exported from the claude.ai document. If anything changes, it is updated here.

## Goal and scope

Phase 1 ("See") shows the floors, rooms and Claude Code agents with their state, and lets you know whether the PC is asleep and wake it. It does not launch agents or talk to them: that comes in later phases and nothing is brought forward.

- **Floor** = a project. **Room** = a department: a PC folder registered in the configuration.
- **Agent** = a background Claude Code session (`claude --bg`) whose folder is inside a room.
- **Floor boss** = one per floor. In phase 1 it is only drawn in its office; its job (suggesting Opus or DeepSeek) starts in phase 2.
- It is used from the phone, the tablet and the computer with the same features; only the layout changes.
- DeepSeek will do the implementation. A person reviews every PR: readable changes, at most 400 lines, no commits or merges without their OK.

## Architecture and security

The web is served from the Raspberry, which is always on; the PC is only queried through it. All traffic goes over Tailscale and there are no open ports on the router.

```
Phone/laptop ──Tailscale──▶ Raspberry · gateway ──Tailscale──▶ PC · agent-server
                                    │                               ▲
                                    └──── Wake-on-LAN over cable ───┘
```

The Raspberry is the only door to the PC: if the PC does not answer, the Raspberry wakes it over the cable.

- **gateway** (Raspberry, Node + TypeScript): serves the web, sends the Wake-on-LAN over the cable, knows whether the PC answers and forwards requests to the PC.
- **agent-server** (PC, Windows, Node + TypeScript): reads the department configuration, queries the Claude CLI and keeps Windows from suspending while agents are working.
- **web** (Angular 22): the office in pixel art.
- **shared**: the contract types between the three parts.

### Security rules (not negotiable)

1. Both servers listen only on `127.0.0.1` and are published on the Tailscale network with `tailscale serve`. No `tailscale funnel`.
2. Tailscale ACLs only let the Raspberry reach the PC. There is no login screen: access is controlled by Tailscale.
3. Any `Origin` other than the allowed one is rejected. A request that changes something without a valid `Origin` is rejected.
4. The CLI runs with `execFile`/`spawn` and `shell: false`, with fixed arguments. A shell command is never built from text.
5. The web sends ids, never paths. Paths live only in agent-server's local configuration.
6. Agent permissions are never skipped: no `--dangerously-skip-permissions`, no `bypassPermissions` and no changes to their settings. Approving permissions is out of scope: the office notifies and the person enters the session.
7. The MAC address, the paths and any credential go in local configuration, outside git.
8. The files in `~/.claude/jobs/` are neither read nor parsed.

## Closed decisions

All open decisions of phase 1 are taken. They apply as they are in the code and in the installation.

| Topic | Decision | Consequence |
| --- | --- | --- |
| Sessions shown | Background only (`kind: 'background'`) | Interactive ones are dropped; background ones are the only ones with `state` |
| When the PC is not in use | It is suspended | Wake-on-LAN tested from suspend; agents pause and continue on wake |
| Suspend with agents working | Avoided, in phase 1 | agent-server asks Windows not to suspend while any agent is `working` |
| agent-server startup | Task Scheduler task at logon, with the PC user | It uses that user's CLI credentials; no service needed |
| Login | There is no login screen | Access is controlled by Tailscale |
| Visual theme | Light only | Daytime office; night only appears with the PC asleep |

## Shared contract (shared)

The types live in `shared/` and the three parts consume them. The web never receives a disk path.

```typescript
export type AgentState = 'working' | 'blocked' | 'done' | 'failed' | 'stopped';
export type PcStatus = 'unknown' | 'online' | 'offline' | 'waking';

export interface Department { id: string; name: string }
export interface Floor { id: string; name: string; departments: Department[] }

export interface Agent {
  id: string;              // short CLI id (the one for claude attach)
  name: string | null;
  departmentId: string;
  state: AgentState;
  waitingFor: string | null;
  startedAt: number;       // Unix ms
}

export interface OfficeSnapshot { floors: Floor[]; agents: Agent[]; updatedAt: number }
export interface PcStatusResponse { status: PcStatus }
export interface ApiError { error: 'cli' | 'pc-offline' | 'origin' | 'not-found' | 'wake' }
```

### Endpoints

| Server | Method and path | Response | Errors |
| --- | --- | --- | --- |
| agent-server | `GET /api/health` | `{ ok: true }` | — |
| agent-server | `GET /api/office` | `OfficeSnapshot` | `502 { error: 'cli' }` |
| gateway | `GET /api/pc/status` | `PcStatusResponse` | — |
| gateway | `POST /api/pc/wake` | `202 PcStatusResponse` | `403 { error: 'origin' }`, `502 { error: 'wake' }` |
| gateway | `GET /api/office` | forwards agent-server's | `503 { error: 'pc-offline' }` |

### What the CLI returns

`claude agents --json --all` returns an array, checked against real output on 14/12/2026 and against the [agent view documentation](https://code.claude.com/docs/en/agent-view):

- Always: `cwd` (on Windows, with backslashes), `kind` (`interactive` or `background`) and `startedAt` (Unix ms).
- Background only: `id` (short id, the one for `claude attach`) and `state`, which is `working`, `blocked`, `done`, `failed` or `stopped`: the same values as `AgentState`.
- While the process is alive: `pid` and `status` (`busy`, `waiting` or `idle`). A finished session no longer has them.
- With `status: 'waiting'`: `waitingFor`, which can be `permission prompt`, `input needed`, `sandbox request`, `worker request` or `dialog open`.
- Optional: `sessionId` and `name`.

Real example of a finished background session:

```json
{ "id": "0e92924f", "cwd": "C:\\Users\\usuario\\proyectos\\agents-office", "kind": "background", "startedAt": 1797280833462, "sessionId": "0e92924f-25c9-4af3-9ab7-e9b42e9e53a8", "name": "revisor", "state": "done" }
```

An entry with a `state` outside that list is dropped. `waitingFor` is only copied to the `Agent` if it comes as text; otherwise, `null`.

## agent-server (PC)

agent-server turns the Claude CLI output into an `OfficeSnapshot` and keeps the PC awake while any agent is working. It is read only in phase 1.

1. **Local configuration** (outside git): floors and, in each one, departments with `{ id, name, path }`. It is validated at startup: `id` as a slug with no repeats, `path` absolute and existing. If anything fails, the server does not start.
2. **CLI module**, the only one that calls `claude`: `execFile(claudePath, ['agents', '--json', '--all'], { shell: false, timeout })`. On Windows, `claude` is an npm `.cmd` that `execFile` without a shell cannot launch, so the local configuration has `claudePath`: the absolute path of the real executable (for example `…\node_modules\@anthropic-ai\claude-code\bin\claude.exe`), validated at startup as an existing file. The output is parsed as `unknown` and validated with type guards; whatever does not fit is dropped.
3. **Filter**: only `kind === 'background'`.
4. **From agent to room**: paths are normalized (slashes, upper and lower case on Windows, `path.resolve`). A `cwd` equal to a department's path or inside it belongs to that department; if several match, the longest path wins. This covers the worktrees in `.claude/worktrees/`. An agent outside every department is ignored.
5. **Cache**: a single CLI call at a time; the result is reused for about 3 s so that several tabs do not launch several processes.
6. **Keep awake**: agent-server queries the CLI on its own every 30 s, even when nobody has the web open, and reuses the cache from point 5. If any agent is `working`, it asks Windows not to suspend; if none is left, it withdraws the request. `blocked` does not count: the agent is waiting for the person and can pause. If the query fails, whatever was there is kept. Mechanism, checked on the PC on 15/12/2026:
   - A dedicated module launches `powershell.exe` with `spawn`, `shell: false`, `windowsHide: true` and fixed arguments: `-NoLogo -NoProfile -NonInteractive -Command <script>`. The script is a constant in the code, with nothing coming from outside:
     ```powershell
     $ErrorActionPreference = 'Stop'; Add-Type -Namespace AgentOffice -Name Power -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint esFlags);'; if ([AgentOffice.Power]::SetThreadExecutionState([uint32]'0x80000001') -eq 0) { exit 1 }; [Console]::Out.WriteLine('ready'); [void][Console]::In.ReadToEnd()
     ```
   - `0x80000001` is `ES_CONTINUOUS | ES_SYSTEM_REQUIRED`: it prevents idle suspend, but not the one the person asks for (button, Start menu). The screen can turn off. No `ES_DISPLAY_REQUIRED` and no `ES_AWAYMODE_REQUIRED`.
   - The request lasts as long as the child process lives, which stays waiting on its stdin. To withdraw it, agent-server closes the stdin and the child ends. If agent-server crashes, the stdin closes on its own and the child ends too: the PC is never kept awake by an orphan process.
   - At most one child process at a time. If the child dies on its own or does not write `ready`, it is logged and retried on the next query.
   - On any system other than Windows, the module does nothing.
7. **Network**: it listens on `127.0.0.1`, rejects a disallowed `Origin` and is published with `tailscale serve`.

Vitest tests: configuration validation, JSON parsing (good, bad and empty entries), path assignment (similar prefixes such as `web` and `web-old`, case, worktrees), interactive filter, `Origin` rejection and the keep-awake logic with a faked process: it is requested when an agent becomes `working`, a second child is not launched, it is withdrawn when none is left and it is retried if the child dies.

## gateway (Raspberry)

The gateway is the only thing the web sees. It knows whether the PC answers, wakes it and forwards requests to it.

1. **Web**: serves the Angular build.
2. **`GET /api/pc/status`**: calls the PC's `/api/health` over Tailscale with a timeout of about 2 s. If it answers, `online`; if not, `offline`. It also returns `waking` while the Wake-on-LAN is being sent and, after it is sent, for about 120 s while the PC does not answer. Once the PC answers, the window ends: if it goes down again, the status is `offline`.
3. **`POST /api/pc/wake`**: requires a valid `Origin`. The MAC address comes from the local configuration and is validated with a regular expression. It runs `execFile('wakeonlan', [mac], { shell: false })`, which is what has already been tested. If it is already `waking`, it does not send it again. If `wakeonlan` fails or times out, the error is logged on the server, the state does not become `waking` and the answer is `502 { error: 'wake' }`.
4. **`GET /api/office`**: forwarded to the PC. If the PC does not answer, `503 { error: 'pc-offline' }`.
5. **Network**: it listens on `127.0.0.1` and is published with `tailscale serve`.

Vitest tests: `online`, `offline` and `waking` states (with a faked clock), wake rejected without `Origin` or with a foreign one, invalid MAC, no resend during `waking`, the `502 wake` when sending fails, and the forward's 503.

## web (Angular 22)

The web is a single screen, the office, with a store that polls the gateway periodically. In phase 1 there is only one action: waking the PC.

### OfficeStore (NgRx SignalStore)

- Initial state with plain values: `{ floors: [], agents: [], selectedFloorId: null, pcStatus: 'unknown', updatedAt: null, isLoadingOffice: false, isWaking: false, error: null }`, with `error: 'loading' | 'waking' | null`.
- `pollOffice` (`rxMethod`): a `timer` that, with `exhaustMap`, requests `/api/pc/status` and, only if the PC is `online`, also `/api/office`. `exhaustMap` skips a tick while the previous poll is still in flight, so a slow answer is neither cancelled nor stacked. Both requests share a timeout of 20 s. A single `tapResponse` at the end of each poll, so a failure does not stop polling. It starts in `withHooks.onInit`; no `effect`.
- `wakePc` (`rxMethod`): `POST /api/pc/wake` with a timeout of 10 s; with the response, `pcStatus` becomes `waking` and polling continues. If it fails (`502 { error: 'wake' }` or no answer), `error` becomes `'waking'` and `pcStatus` does not change. A later poll that finds the PC `online` clears `error: 'waking'`, so the notice does not stay once the PC is awake.
- `computed`: selected floor, agents per room and count per state for the floor.
- If the selected floor disappears from the configuration, it falls back to the first one (`linkedSignal`).

### Screen

- Elevator-style floor buttons; the current floor lights up.
- Blackboard with the day's count.
- Continuous floor: the boss's office and then one area per room, with its hanging sign and its desks.
- Each desk: figure in the state's pose, monitor in the state's color, plate with the name and, below, a small colored square and the state text.
- With the PC `offline` or `waking`: the office in the dark with the notice and the Wake button.
- Grids respond to the container width (container queries). Same components on phone and computer; nothing is hidden.

### Rules that apply

- Standalone components and `OnPush`; `inject()` in private `readonly #` fields.
- Texts with ngx-translate; no visible text written by hand.
- Icons only with `<app-icon name="…" />` from the project's own set in `web/public/icons/`.
- Buttons: Bootstrap classes (`btn btn-primary`, `btn btn-outline-primary`) with the pixel theme on top; always `type="button"`; disabled with `[disabled]`; loading as a class on the button itself.
- Vitest tests for the store: polling with the PC `online` and `offline`, load error and wake.

## Visual design

Everything visual is in `design/` and is integrated as is: sprites, SCSS theme and rules in `design/README.md`. Summary:

The office is front-view pixel art, with the feel of a 2000s corporate office and no logos or characters from any series. The interface is part of that world: no white cards with rounded corners.

| State | Pose | Monitor | Text (UI, es) |
| --- | --- | --- | --- |
| `working` | Typing | Blue `#3A6FD8` | trabajando |
| `blocked` | Hand raised | Yellow `#E3B437` | te espera |
| `done` | Relaxed, smiling | Green `#7FA65A` | terminado |
| `failed` | Hands on head | Red `#E24B4A` | falló |
| `stopped` | Asleep on the desk, with Zs | Off | parado |

- Own SVG sprites made of rectangles, with `shape-rendering: crispEdges`. No drawing or animation libraries.
- CSS animations with `steps()`; they stop with `prefers-reduced-motion`.
- Fonts: VT323 for text (18 px or more) and Silkscreen for signs and plates.
- Block buttons with a bevel and a hard 2 px shadow; no rounded corners; instant transitions.
- The boss: dark suit, red tie and grey hair, in a glass office with blinds.

## PR breakdown

Phase 1 is 8 PRs of at most 400 lines each (added plus removed), tests included. The lockfile and code generated by Angular CLI do not count. They go in this order.

| No. | Part | What it includes | Key tests |
| --- | --- | --- | --- |
| 1 | shared + agent-server | Types, skeleton, validated configuration, `127.0.0.1`, `/api/health` | Invalid configuration, `Origin` rejection |
| 2 | agent-server | CLI module, parsing, filter, room assignment, cache, `/api/office` | Bad JSON, similar paths, interactive ones out |
| 3 | agent-server | Keep awake while there are agents `working` | Requested and withdrawn at the right moment |
| 4 | gateway | Skeleton, static files, `Origin`, `/api/pc/status`, `/api/office` forward | `online`, `offline`, 503 |
| 5 | gateway | `POST /api/pc/wake`, validated MAC, `waking` state | No `Origin`, bad MAC, no resend |
| 6 | web | Skeleton, ngx-translate, `app-icon`, Bootstrap pixel theme, `OfficeStore` with polling | Store: polling, error, wake |
| 7 | web | Office: floor buttons, blackboard, boss's office, rooms, desks and sprites | Counts and grouping by room |
| 8 | web | Office in the dark, notice and Wake button; review on phone and computer | Button states in the store |

If a PR does not fit in 400 lines, it is split before starting. PR 7 is the most likely: the sprites can go in their own PR.

## Installation and setup

The normal case is to suspend the PC and wake it with Wake-on-LAN from the Raspberry, over the cable. Powering it on from off remains plan B and requires the BIOS step.

### PC (Windows 11, ASUS PRIME B550-PLUS, Realtek network)

- [x] Hard disk set to "Never", fast startup disabled, Wake-on-LAN enabled on the network card.
- [ ] BIOS, to power on from off: Advanced → APM Configuration → `ErP Ready: Disabled` and `Power On By PCI-E: Enabled`. Test it by shutting the PC down and sending the packet from the Raspberry.
- [ ] Tailscale in "Run unattended" mode.
- [ ] agent-server with a Task Scheduler task "at logon" with the PC user.
- [ ] `tailscale serve` publishing agent-server on the Tailscale network.

From off, Windows stays on the sign-in screen: the task does not run and there are no agents until someone signs in. That is why suspending is the normal case.

### Raspberry (joseserver)

- [x] On cable, with `wakeonlan` working.
- [ ] gateway with automatic startup and published with `tailscale serve`.
- [ ] Local configuration with the PC's MAC address (outside git).

### Tailscale

- [ ] ACL: only the Raspberry reaches the PC; the phone and the laptop reach the Raspberry.

## Pending checks and next phases

Three things were left to check before programming phase 1; the rest belongs to later phases.

### Before phase 1

- [x] Get real output from `claude agents --json --all` and confirm the field names before typing them.
- [x] How to ask Windows not to suspend from Node: PowerShell child process with `SetThreadExecutionState`, described in agent-server point 6. Checked against the [Microsoft documentation](https://learn.microsoft.com/en-us/windows/win32/api/winbase/nf-winbase-setthreadexecutionstate).
- [ ] How the gateway starts on its own on the Raspberry (for example, a systemd service).

### Next phases

| Phase | What it adds | Open |
| --- | --- | --- |
| 1b · See everything | DeepSeek agents (OpenCode) and the automatic review in the office; see "Phase 1b" below | How OpenCode exposes its sessions; whether `claude agents --json --all` lists `claude -p` sessions |
| 2 · Send | Task request in the room; the boss says "simple" or "complex"; the person confirms Opus or DeepSeek; `claude --bg` in the folder | Boss model; whether each room allows DeepSeek (proposal: no by default); worktrees (`worktree.bgIsolation`) |
| 3 · Create | "New project" creates the folder, the git repository and its room, inside a base folder | — |
| 4 · Talk | Read what an agent answers and reply to it | The documentation does not explain how to send a message without a terminal; format of `claude logs` |
| 5 · Notify | Each agent's report when it finishes, project board, daily email and immediate notice | Report format; the `server` agent does not mention OpenCode or email yet |

### Phase 1b

The office should show all the work on the floor, not only `claude --bg` sessions. Phase 1b starts after PR 8 and does not change the phase 1 breakdown.

- **What it adds**: the DeepSeek agents working through OpenCode, and the automatic review of each PR (round N of 3; build and tests, reviewing or fixing; Approved or stopped).
- **Before designing it**, two checks against the documentation and real output (done on 15/12/2026):
  1. How OpenCode exposes its sessions and their state. OpenCode 2.5.1 has an HTTP API on its server (`opencode serve`), marked experimental and protected with a password:
     - `GET /api/session` lists the sessions (it filters by `directory`); `GET /api/session/active` gives the ones running now; `GET /api/session/{id}/permission` gives the permission requests waiting for the person.
     - `active` only knows the sessions of that server process. Zed starts its own server (`opencode serve --stdio`), which cannot be reached over HTTP, so its sessions are not visible from outside.
     - Without a server, the only source is OpenCode's SQLite database (`opencode debug paths db`), whose schema is not documented.
  2. Whether `claude agents --json --all` lists the `claude -p` sessions the reviewer runs in. Yes, only while it runs: it appears with `kind: "interactive"`, its `pid`, its `cwd` and `status: "busy"`, without `state`. When it finishes it disappears. agent-server leaves interactive sessions out, so today the review is not seen.
- **Proposal for the DeepSeek agents**, to confirm: OpenCode always runs through one shared local server on the PC (as the automatic tasks already do), and agent-server asks that server for the sessions of each department folder, with the same `127.0.0.1` and password rules as the rest. A session started from Zed with its own server is not seen. Reading the database is left out because its schema is not documented.
- **Proposal for the review**, confirmed by check 2 (the reviewer's `claude -p` session says nothing about rounds): the review plugin (`.opencode/plugins/`) writes its current state to a file in `.opencode/review/`. agent-server reads it in each department folder and adds it to `OfficeSnapshot` as a new field, so the contract change is additive and the phase 1 web can ignore it.
- Nothing from phase 1b is built before phase 1 is finished.
