# agent-office

The virtual office of my Claude Code agents: a pixel art website where each project is a floor, each folder a room and each agent a figure at its desk that shows what it is doing (working, waiting for me, done, failed or stopped).

It opens from the phone or the computer, also from outside home, through Tailscale. If the PC is asleep, the office is shown in the dark and can be woken with Wake-on-LAN.

## Status

In progress: phase 1 ("See") is specified and designed, and it is implemented in 8 PRs. PRs 1 to 4 (agent-server and the first part of the gateway) are merged.

## How it is set up

```
Phone/laptop ──Tailscale──▶ Raspberry · gateway ──Tailscale──▶ PC · agent-server ──▶ claude CLI
                                    │                               ▲
                                    └──── Wake-on-LAN over cable ───┘
```

| Folder | What it is |
| --- | --- |
| `web/` | Angular 22: the office |
| `gateway/` | Node + TypeScript on the Raspberry: serves the web, wakes the PC and forwards requests to it |
| `agent-server/` | Node + TypeScript on the PC (Windows): reads the agents from the Claude Code CLI |
| `shared/` | Contract types between the three parts |
| `design/` | Design kit: sprites, theme and visual rules |
| `docs/` | Specifications |

## Documentation

- [`docs/spec-phase-1.md`](docs/spec-phase-1.md): phase 1 specification and PR breakdown.
- [`design/README.md`](design/README.md): design kit.

## Phases

1. **See:** rooms and agents with their state; know whether the PC is asleep and wake it.
   - **1b. See everything:** also the DeepSeek agents and the automatic review of each PR.
2. **Send:** launch an agent in a room; the floor boss suggests the model.
3. **Create:** new project with its folder, repository and room.
4. **Talk:** read what an agent answers and reply to it.
5. **Notify:** daily email summary and notices of blockers.
