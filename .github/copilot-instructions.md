# wplan marks — instructions

Orca plugin (TypeScript, `trusted-worker`) for https://wplan.office.lan: check in/out from the right
sidebar, month calendar with absences, automatic marks by a work norm. Primary AI context: `CLAUDE.md`.

## Repository structure

```
orca-plugin.json        manifest: panel, commands, status bar item, settings, capabilities
README.md               user-facing behaviour
tsconfig.json           extends .orca/types/tsconfig.json
src/
  protocol.ts           panel <-> worker contract (Day, Interval, LogEntry, State, requests, events)
  worker.ts             worker entry: settings, plan, tick, auto marks, handlers, commands
  schedule.ts           pure time logic (plan, norm re-check, zones, day status)
  wplan.ts              WplanClient: GraphQL transport, cookies, login, queries
  panel.tsx             panel entry (components UI)
  node.d.ts             minimal Node typings
  *.test.ts(x)          tests; panel.check.ts — scenarios for `orca plugin check`
.github/
  architecture/         conventions.md, wplan-api.md
  decisions/            identity, rules, style, rejected, lessons
  plans/                multi-phase plans
  retrospectives/       one file per task
.orca/                  generated types and shots (git-ignored)
```

### Where to find things

| Need | Look in |
|---|---|
| A GraphQL call, headers, login, cookies | `src/wplan.ts`, `.github/architecture/wplan-api.md` |
| When auto marks fire, norm re-check | `src/schedule.ts` (`planDay`, `alignPlan`, `recheckAt`, `due`), `tick` in `src/worker.ts` |
| What the panel receives | `State` in `src/protocol.ts`, `state()` in `src/worker.ts` |
| Calendar labels, legend, English names | `STATUS`, `REASONS`, `LEGEND` in `src/panel.tsx` |
| Settings keys and defaults | `orca-plugin.json` `contributes.settings`, `settings()` in worker, `loadSettings()` in panel |
| Patterns and data flow | `.github/architecture/conventions.md` |

## Build and test

```sh
orca plugin test . --json
orca plugin check . --json
npx -p typescript tsc -p .
orca plugin dev watch . --check --shot ./.orca/shots --json
```

## Repo rules

- No polling of wplan: requests happen on panel open, Refresh, login/mark, or a due auto mark.
- Never auto check-out before the work norm; the norm counts from the first interval of today.
- Auto marks only on a working day (`isWorkday`) and only when the wplan button matches the action.
- Password and cookies only in Orca secrets.
- No runtime dependencies; add Node typings to `src/node.d.ts` when `wplan.ts` needs a new API.
- Panel and calendar text in English; translate wplan reasons through `REASONS`.
- Comments: only where code would be read wrong; JSDoc `/** */` for members, 1-3 lines.

## Tools

Orca plugin API (`orca`, `orca/worker`, `orca/testing` from `.orca/types`), Node `https`/`tls`/`crypto`
inside the worker. No npm packages.

## Knowledge System (.github/)

| Path | Purpose |
|---|---|
| `architecture/conventions.md` | Patterns, data flow, auto-mark algorithm, tests |
| `architecture/wplan-api.md` | wplan GraphQL operations, fields, probing method |
| `decisions/identity.md` | What the plugin is and is not, who decides |
| `decisions/rules.md` | Non-negotiable rules |
| `decisions/style.md` | Code, comment and UI text style |
| `decisions/rejected.md` | Rejected approaches with reasons |
| `decisions/lessons.md` | Lessons learned through mistakes |
| `plans/` | `YYYY-MM-DD-feature.md` plans with checkboxes |
| `retrospectives/` | One file per task, appended |

## Agents & Skills

| Skill (user-scoped, `~/.agents/skills/`) | Use |
|---|---|
| `orca-cli`, `orca-computer-use`, `orchestration` | Drive Orca, its windows and worker agents |
| `ponytail`, `ponytail-review`, `ponytail-audit`, `ponytail-debt`, `ponytail-gain`, `ponytail-help` | Smallest-change mode and its reviews |
| `impeccable`, `design-taste-frontend`, `web-design-guidelines`, `diagram-design` | UI design and review, diagrams |
| `caveman*`, `cavecrew` | Compressed communication modes |
| `update-project-docs`, `project-init`, `find-skills` | Docs sync, project bootstrap, skill discovery |
| `doc-audit`, `doc-impl-audit`, `doc-method-audit` | Document audits |
| `clickhouse-*`, `ch-patch-from-root`, `db-schema-*`, `confluence-*`, `gitlab-read` | Other projects; not used here |

No project-scoped agents or skills.

## Large feature = plan in plans/

A task that spans several phases or sessions gets `.github/plans/YYYY-MM-DD-feature.md` with
`[ ]` / `[x]` steps and a summary of what is done and what remains.

## End-of-feature checklist

1. Tests, check and `tsc` green.
2. Panel shot reviewed when UI changed.
3. README.md matches behaviour.
4. Patterns -> conventions.md; wplan facts -> wplan-api.md; lessons -> decisions/lessons.md.
5. Retrospective appended.

## Session retrospective

Append to `.github/retrospectives/<task>.md`: what was done, how, what could be better, durable
lessons. Promote durable lessons into `decisions/lessons.md`.

## Language

Talk to the owner in Russian. Code, docs and UI text in English.
