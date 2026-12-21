# CLAUDE.md — wplan marks

Orca plugin (TypeScript, `trusted-worker`, components panel) for https://wplan.office.lan: check in/out
from the right sidebar, month calendar with absences, automatic marks by a work norm.

## Identity and Style

- Single owner, personal tool for the office.lan wplan account. The owner decides; talk in Russian.
- Optimize for: correct marks (never check out before the norm), few requests to wplan, small code.
- UI text in the panel and calendar is English only; wplan data in Russian is translated (`REASONS`).

## Principles

- Talk to wplan only when needed: panel open, Refresh button, a due auto mark. No periodic polling.
- The real day in wplan beats the settings: the norm counts from the first interval of today.
- Never auto check-out before the norm is worked; re-check after the rest plus a random human delay.
- Auto marks only on a working day of the wplan calendar and only when the wplan button matches.
- Password and cookies go to Orca secrets, never to settings, storage or logs.

## What NOT to Do

- No `setInterval` that calls wplan (the 5-minute state refresh was removed on purpose).
- No fixed check-out time setting: check-out follows the norm, not the clock.
- No new runtime dependencies: the plugin ships no `node_modules`; Node APIs are typed in `src/node.d.ts`.
- Do not mark a day non-working because an absence reason exists; trust `isAbsence` from wplan.
- Do not show Russian text in the calendar.

## Project Knowledge System

| Path | Purpose |
|---|---|
| `.github/copilot-instructions.md` | Navigation map, rules, workflow (same facts as this file) |
| `.github/architecture/conventions.md` | Patterns, data flow, auto-mark algorithm, test patterns |
| `.github/architecture/wplan-api.md` | GraphQL operations and fields used, how they were found |
| `.github/decisions/` | identity, rules, style, rejected, lessons |
| `.github/plans/` | Plans for multi-phase features |
| `.github/retrospectives/` | One file per task, appended |

## Build Commands

```sh
orca plugin test . --json                      # unit + panel + worker tests (orca/testing)
orca plugin check . --json                     # manifest + panel scenarios from src/panel.check.ts
npx -p typescript tsc -p .                     # type check (types in .orca/types)
orca plugin dev watch . --check --shot ./.orca/shots --json   # live load + PNG of the panel
```

## Architecture

```
orca-plugin.json     manifest: panel `marks`, commands, status bar item, settings, capabilities
src/protocol.ts      panel <-> worker contract: Day, Interval, LogEntry, State, request/event types
src/worker.ts        worker: settings, plan, tick (60 s), auto marks, request handlers, commands
src/schedule.ts      pure time logic: planDay, alignPlan, recheckAt, due, worked, zones, dayStatus
src/wplan.ts         WplanClient: GraphQL over https with browser headers, cookies, re-login
src/panel.tsx        panel UI: mark button, auto switch, worked timer, calendar, legend, settings
src/node.d.ts        minimal Node typings for wplan.ts
src/*.test.ts(x)     tests; src/panel.check.ts — scenarios for `orca plugin check`
```

Worker state (Orca storage): `plan` {date,key,inAt,outAt}, `done` {date,in,out,failures},
`workday`, `timeZone`, `log`. Settings: `login`, `autoEnabled`, `startTime`, `workNorm`,
`spreadMinutes`, `scheduleZone`. Secrets: `password`, `cookies`.

Panel requests: `wplan.state`, `wplan.login`, `wplan.mark`, `wplan.calendar`; event `wplan.changed`.

Auto marks: check-in at `start + random(spread)`; first check-out attempt at `inAt + norm + random`.
At the attempt the worker reads today's intervals once; if the norm is not worked it schedules
`now + rest + 1 min + random(spread)`. `alignPlan` moves the plan onto the real first interval.

Calendar: `personalReportDays` (days with a norm) + `personalAbsences` (vacation etc., which the
report leaves out) merged in `WplanClient.days`; panel maps reasons to English via `REASONS`.

## Key Lessons Learned

Full list: `.github/decisions/lessons.md`. Highlights:
- wplan omits vacation days from `personalReportDays`; use `personalAbsences` for them.
- GraphQL introspection is off, but field suggestions ("Did you mean") work without auth: probe fields with curl.
- wplan returns wall-clock times in its own zone (`timeZoneIanaName`); convert with `wallToEpoch`.
- Re-rolling a random delay on every refresh moves the plan; keep an already aligned time.
- Use `orca plugin shot` / `dev watch --shot` to see the panel; the dev-watch shot shows live data.

## Git Workflow

- Default branch `main`; work on a feature branch, commit only when the owner asks.
- `.orca/` and `node_modules/` are ignored.

## End-of-Feature Checklist

1. `orca plugin test . --json`, `orca plugin check . --json`, `tsc` — all green.
2. Look at a panel shot when the UI changed.
3. README.md behaviour notes match the code.
4. New pattern -> conventions.md; wplan API fact -> wplan-api.md; lesson -> decisions/lessons.md.
5. Append the task retrospective in `.github/retrospectives/`.

## Agents & Skills

| Skill (user-scoped, `~/.agents/skills/`) | Use |
|---|---|
| `orca-cli`, `orca-computer-use`, `orchestration` | Drive Orca, its windows and worker agents |
| `ponytail`, `ponytail-review`, `ponytail-audit`, `ponytail-debt` | Smallest-change mode and its reviews |
| `impeccable`, `design-taste-frontend`, `web-design-guidelines` | Panel UI design and review |
| `update-project-docs`, `project-init` | Keep CLAUDE.md and `.github/` in sync |

No project-scoped agents or skills.
