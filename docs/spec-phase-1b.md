# agent-office · Phase 1b specification

16/12/2026 · Draft. Phase 1 (`docs/spec-phase-1.md`) still applies; where the two disagree, this file wins.

## Goal and scope

Phase 1b ("See everything") shows all the work on a floor, not only `claude --bg` sessions:

- The **DeepSeek agents**: OpenCode sessions, drawn as desks like the Claude ones but with their own look.
- The **automatic review** of each PR, on a review board per floor: one small reviewer per PR, with its round and phase.

It is still read only. Nothing from phase 2 is brought forward: the office neither starts nor answers OpenCode sessions.

## Closed decisions

| Topic | Decision | Consequence |
| --- | --- | --- |
| Where OpenCode runs | Its shared background service, the default of every local client (desktop app, TUI, Zed) | Only sessions started with `--standalone` are not seen |
| How agent-server asks | `opencode api` with `execFile`, `shell: false` and fixed arguments | The CLI finds the service and authenticates; agent-server stores no port or password |
| Service startup | Task Scheduler task at logon, with the PC user, that runs `opencode-cli.exe service start` | It is always running, like agent-server; it survives suspend |
| Service stopped | agent-server does not start it | No OpenCode agents are shown until it runs again |
| Worktrees | Optional `worktreesPath` per department in the local configuration | Sessions and reviews in `agents-office-wt\…` belong to their room |
| Finished sessions | Running ones and the ones updated since 00:00 (PC local time) | Same window as the blackboard's day count |
| DeepSeek look | Own fixed shirt and tie colors, outside the Claude cycle | Same sprites and poses; only the color variables change |
| Review on the office | A board per floor, one reviewer sprite per PR, pose by phase | New sprites in `design/` before the web PRs |
| Floor styles | Optional `style` per floor in the local configuration; only the room changes, not the agents | A project is recognized at a glance; no project names in the repository |

## What OpenCode returns

Checked on 16/12/2026 against OpenCode 2.5.1 (the desktop app's `resources\opencode-cli.exe` and Zed's build are the same
version), its OpenAPI document (`GET /openapi.json`) and real output. The npm `opencode` in the `PATH` is an old 1.19.6
and is not used: the configuration names the executable.

- `opencode api GET /api/session?parentID=null` → `{ data: Session.Info[], cursor }`, root sessions only, newest first.
  Query parameters go inside the path: `opencode api --param` only fills path parameters. Fields used:
  - `id` (`ses_…`), `title` (optional), `location.directory` (on Windows, with backslashes), `outcome` (optional:
    `succeeded`, `failed` or `interrupted`), `time.created`, `time.updated` and `time.archived` (optional), Unix ms.
  - Also present and not used: `projectID`, `agent`, `model`, `cost`, `tokens`, `permissions`, `time.busy`, `time.idle`.
- `opencode api GET /api/session/active` → `{ data: { [sessionId]: { type: 'running' } } }`.
- `opencode api GET /api/session/{id}/permission` → `{ data: Permission.Request[] }`: the requests waiting for the person.
- `opencode service status` → `stopped` when it is stopped, or its URL (`http://127.0.0.1:<port>`, a different port
  each time) when it runs; exit code 0 in both cases. When stopped, agent-server does not call `opencode api`.

Real example, shortened:

```json
{ "id": "ses_d85041696ffeFjtzZdWgXC4U5s", "agent": "frontend", "outcome": "succeeded", "title": "Task 14: web cleanup",
  "time": { "created": 1797359659473, "updated": 1797360227975 },
  "location": { "directory": "C:\\Users\\usuario\\proyectos\\agents-office-wt\\14-web-cleanup" } }
```

### From session to `Agent`

| OpenCode | `state` | `waitingFor` |
| --- | --- | --- |
| Running, with at least one permission request | `blocked` | `permission prompt` |
| Running, without permission requests | `working` | `null` |
| Not running, `outcome: 'succeeded'` | `done` | `null` |
| Not running, `outcome: 'failed'` | `failed` | `null` |
| Not running, `outcome: 'interrupted'` | `stopped` | `null` |

A session that is not running and has no `outcome`, or an archived one, is dropped.

## Shared contract (additive)

```typescript
export type AgentEngine = 'claude' | 'opencode';
export type ReviewPhase = 'checks' | 'reviewing' | 'fixing' | 'approved' | 'stopped';

export interface Agent {
  // … phase 1 fields, unchanged
  engine: AgentEngine;
}

export interface Review {
  id: string;              // `${departmentId}:${branch}`
  departmentId: string;
  branch: string;
  round: number;
  maxRounds: number;
  phase: ReviewPhase;
  updatedAt: number;       // Unix ms
}

export type FloorStyle = 'office' | 'library' | 'study' | 'classroom' | 'parcels' | 'forge' | 'servers';

export interface Floor { id: string; name: string; style: FloorStyle; departments: Department[] }

export interface OfficeSnapshot { floors: Floor[]; agents: Agent[]; reviews: Review[]; updatedAt: number }
```

The endpoints do not change. The gateway forwards `/api/office` as it is.

## Review plugin (`.opencode/plugins/`)

The plugin lives in the private `.git-ai` repository, not in this one. Its round logic does not change: it also writes
`.opencode/review/status.json` in the folder where it runs, only for the office.

- Contents: `{ branch, round, maxRounds, phase, updatedAt }`, written when the phase changes:
  - `checks`: build and tests running.
  - `reviewing`: the reviewer's `claude -p` running.
  - `fixing`: the issues were sent back to the DeepSeek session.
  - `approved` or `stopped`: the review ended. The file stays; round 1 of the next review removes the folder as today.
- Written in one go (temporary file and rename) so agent-server never reads half a file.
- `state.json` keeps its job (counting rounds) and is not read by agent-server.

## agent-server (PC)

1. **Local configuration**: new `opencodePath` (absolute path of `opencode-cli.exe`, validated as an existing file) and,
   per department, optional `worktreesPath` (absolute, existing folder). If anything fails, the server does not start.
2. **OpenCode module**, the only one that calls `opencode`, with `execFile(opencodePath, args, { shell: false, timeout })`:
   - `['service', 'status']`. If it is stopped, no OpenCode agents and nothing else is called.
   - `['api', 'GET', '/api/session?parentID=null']` and `['api', 'GET', '/api/session/active']`.
   - For each running session of a room, `['api', 'GET', `/api/session/${id}/permission`]`. The `id` comes from the
     parsed output and must match `^ses_[A-Za-z0-9]+$` before it goes into the arguments.
   - Output parsed as `unknown` and validated with type guards; whatever does not fit is dropped.
3. **From session to room**: the phase 1 rule (normalized paths, longest match) over each department's `path` and,
   if it has one, its `worktreesPath`.
4. **Window**: running sessions always; the rest only if `time.updated` is today in the PC's local time.
5. **Reviews**: for each department, `status.json` is read in `path/.opencode/review/` and in each direct subfolder of
   `worktreesPath`. Only fixed file names; nothing that comes from the web. A missing or invalid file is skipped. Ended
   reviews (`approved`, `stopped`) are shown only if `updatedAt` is today.
   An active review (`checks`, `reviewing`, `fixing`) whose `updatedAt` is more than 2 hours old counts as `stopped`:
   OpenCode was closed in the middle and nothing will update the file. From then on it follows the rule for ended
   reviews and does not keep the PC awake. 2 hours is longer than any normal phase.
6. **Snapshot**: Claude agents get `engine: 'claude'`, OpenCode ones `engine: 'opencode'`. Both sources and the reviews
   go in the same 3 s cache. If OpenCode fails, its part is empty and the error is logged: the Claude part still answers.
7. **Keep awake**: an OpenCode agent `working` counts like a Claude one. A review in `checks` or `reviewing` counts too:
   in those phases the DeepSeek session is idle but the plugin is working.

Vitest tests: configuration (`opencodePath`, `worktreesPath`), parsing of the three answers (good, bad, empty), the state
table, the window (today, yesterday, running from yesterday), `ses_` validation, worktree assignment, stopped service,
OpenCode failing without breaking the Claude part, `status.json` (good, invalid, missing, ended yesterday, active for
more than 2 hours) and keep awake with an OpenCode agent and with a review in `checks`.

## web (Angular 22)

- **OfficeStore**: `reviews: []` in the initial state; each floor of `building` carries its reviews. Polling unchanged.
- **DeepSeek look**: `engine === 'opencode'` uses the fixed look, out of the index cycle. The desk's `aria-label` adds the
  engine (translated), because the look is only color.
- **Review board**: on each floor, after the landing and before the boss's office. One reviewer per review with, below,
  the whole branch name (it wraps; cut like the desk plates it would only say "feat/web/3…"), "ronda N de M" and the
  phase text. Empty: a translated "no reviews" line. The board hangs on the wall with `.ao-storey__reviews`.
- Same rules as phase 1: standalone, `OnPush`, ngx-translate, container queries, nothing hidden on the phone.

Vitest tests: the reviews of each floor and a floor without reviews.

## Visual design (added to `design/`)

| Phase | Reviewer pose | Text (UI, es) |
| --- | --- | --- |
| `checks` | Waiting next to an hourglass | pasando tests |
| `reviewing` | Reading the sheet | revisando |
| `fixing` | Handing the sheet back | corrigiendo |
| `approved` | Thumb up, green stamp on the sheet | aprobada |
| `stopped` | Arms crossed, red stamp on the sheet | parada |

- Sprite `review-<phase>.svg`, same grid and rules as the desks (rectangles, `crispEdges`, `steps()` animations that stop
  with `prefers-reduced-motion`), at half the desk size so several fit on the board.
- DeepSeek look: shirt and tie as `--ao-deepseek-shirt` and `--ao-deepseek-tie` in `_tokens.scss`, colors not used by the
  Claude cycle nor by the state colors. Hair and skin keep the cycle.
- The board is the phase 1 blackboard style (`_pixel.scss`); no white cards.

## Building view (added on 17/12/2026)

The office stops showing one floor at a time: it is the cross-section of an office building, seen from the front like a
dollhouse. All floors are always visible, stacked from top to bottom, and each one keeps its rooms side by side. The
phase 1 sprites (desks, boss's office, office in the dark) do not change; only the building around them is new.

| Topic | Decision | Consequence |
| --- | --- | --- |
| Floors shown | All, always, stacked | The floor buttons no longer filter: they scroll to the floor |
| Floor order | By activity, top to bottom (see below) | A floor only moves when its activity level changes |
| Phone | Each floor fits the width; its boss's office and rooms wrap inside it and the floor grows taller | No horizontal scroll and nothing hidden |
| Day count | The phase 1 blackboard, one per floor, as the top row of its storey | Each floor shows its name and its own count |
| PC state | The ground floor is the lobby: a porter at reception, awake with the PC on, asleep with it off | The lobby only shows the state; the wake notice and button go above the building |

### Floor order

Each floor gets an activity level from its agents:

1. Some agent `blocked` (it waits for the person).
2. Some agent `working`.
3. Some agent today in `done`, `failed` or `stopped`.
4. No agents.

A higher level goes higher in the building. Floors with the same level keep the order of the configuration, so polling
does not reorder them while nothing changes.

### Parts of the building

From top to bottom:

- **Roof**: a parapet with `building-roof.svg` (water tank, air conditioning and an antenna whose light blinks).
- **Storeys**: one per floor. Its blackboard on top; below, the landing with `building-elevator.svg`, the boss's office
  and the rooms, as in phase 1. A concrete slab separates each storey from the next. On a phone the elevator is not
  drawn: it is decoration, and the width goes to the desks.
- **Ground floor**: the lobby, with `building-lobby.svg` (glass entrance and reception with the porter).
- **Street**: a strip of pavement.

The outer walls are the facade color on both sides. On a phone the facade gets thinner, but it stays. Everything is
in `design/preview/building.html`.

### The building in the dark

With the PC `offline` or `waking`, the whole building is dark:

- The storeys of the last known floors show only a plaque with their name and `office-night.svg`. Before the first snapshot there
  are none, so three storeys without plaques are drawn.
- The lobby uses `building-lobby-night.svg` (the porter asleep).
- The phase 1 notice with the Wake button goes above the building, right under the header: waking the PC is what the
  screen is for in that state, and with several floors the lobby is a long scroll down.

### web

- **OfficeStore**: a `computed` `building` returns the floors in activity order, each one with its rooms, its count and its
  level. `selectedFloorId` only marks the elevator button that was pressed last.
- **Elevator**: the header buttons scroll to the floor with `scrollIntoView({ behavior: 'instant' })` (no smooth movement).
- Vitest tests: each activity level, a tie keeping the configuration order, a floor moving up when an agent becomes
  `blocked`, the count of each floor, and the dark building without floors.

## Floor styles

Each floor has a style: its walls, floor, one furniture piece per room and one ornament behind each desk. The agents,
the boss's office, the elevator, the signs and the boards are the same on every floor. In the dark all floors are equal.

| Style | Idea |
| --- | --- |
| `office` | Modern office. The default one; it keeps the frame, cabinet and plant cycle behind the desks |
| `library` | Library with wooden floor and bookshelves |
| `study` | Reading room with carpet, corkboard and lamp |
| `classroom` | Classroom with a blackboard |
| `parcels` | Parcel room with brick walls and boxes |
| `forge` | Stone and metal forge, with armor and a brazier |
| `servers` | Server room |

- **shared**: `FloorStyle`, `Floor.style` and the list `FLOOR_STYLES`, built like `REVIEW_PHASES`.
- **agent-server**: optional `style` per floor in the local configuration. Missing: `office`. Not in the list: the
  server does not start and says which floor is wrong. The snapshot always carries a style.
- **web**: the storey has the class `ao-style--<style>`, each room ends with the furniture piece and the desk ornament
  is hidden or replaced by CSS. Everything else is in `design/theme/_floor-styles.scss`. The sprites are served from
  `web/public/floor-styles/`. A snapshot without style (an older agent-server) is drawn as `office`.
- Below 40rem the furniture is only drawn in rooms without agents: with agents it would add an empty row.

## PR breakdown

At most 400 lines each, tests included. Order: 1b-1 to 1b-5, then the building (1b-8 to 1b-12), then 1b-6 and 1b-7.

| No. | Part | What it includes | Who |
| --- | --- | --- | --- |
| 1b-1 | design | Reviewer sprites (5 phases), DeepSeek tokens, preview | Opus |
| 1b-2 | plugin (`.git-ai`) | `status.json` with atomic write, and its tests | Opus: it is the review automation itself |
| 1b-3 | shared + agent-server | Contract, configuration, OpenCode module and parsing | DeepSeek |
| 1b-4 | agent-server | Room assignment, window, merge into the snapshot, keep awake | DeepSeek |
| 1b-5 | agent-server | Reading `status.json`, `reviews` in the snapshot | DeepSeek |
| 1b-6 | web | Store `reviews`, DeepSeek look on the desks | DeepSeek |
| 1b-7 | web | Review board on the floor | DeepSeek |
| 1b-8 | design | Building sprites, tokens, theme and `preview/building.html` | Opus |
| 1b-9 | web | Store: `building` in activity order, with its tests | DeepSeek |
| 1b-10 | web | Building by day: roof, storeys, lobby and elevator buttons | DeepSeek |
| 1b-11 | web | Building in the dark: plaques, `office-night.svg` per storey, lobby at night with the wake notice | DeepSeek |
| 1b-12 | web | Wake notice above the building; remove what only the one-floor view used (below) | DeepSeek |
| 1b-13 | agent-server | An active review not updated for 2 hours counts as `stopped` | DeepSeek |

PR 1b-12 removes `selectedFloor`, `floorStateCounts` and `floorRooms` from the store with their tests, the `.ao-floor`
style and the `office.floor` text: nothing uses them since 1b-10. `selectedFloorId` and `selectFloor` stay, for the
elevator button.

Then the floor styles, in this order: 1b-14, 1b-15 and 1b-16.

| No. | Part | What it includes | Who |
| --- | --- | --- | --- |
| 1b-14 | design | Sprites and theme of the seven styles, `preview/floor-styles.html` | Opus |
| 1b-15 | shared + agent-server | `FloorStyle` in the contract, `style` in the configuration and the snapshot | DeepSeek |
| 1b-16 | web | Class per storey, furniture piece and desk ornament | DeepSeek |

## Installation

- [ ] `opencodePath` and the `worktreesPath` of each department in agent-server's local configuration.
- [ ] `style` of each floor in agent-server's local configuration.
- [ ] OpenCode service with a Task Scheduler task "at logon" with the PC user: `opencode-cli.exe service start`, from
  the desktop app's `resources` folder. The command starts the service and returns at once (checked on 16/12/2026).

## Checks before PR 1b-3

- [x] Whether Zed (ACP) connects to the shared service: yes. With the service running, a session opened from Zed in
  `agents-office` appeared in `/api/session` with its directory, agent and `outcome` (16/12/2026).
- [x] Child sessions (subagents): none exist yet to check the default list, so agent-server always asks for root
  sessions with `parentID=null` (checked on 16/12/2026: with it, only the 8 root sessions; with an unknown parent, none).
- [x] What `opencode service status` prints when the service runs: its URL, as described above (16/12/2026).
