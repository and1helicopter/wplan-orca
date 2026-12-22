# wplan auto marks and absence calendar — 2026-12-21

## What was done

- Removed the 5-minute worker refresh; the panel loads wplan on open and by Refresh.
- "Worked today" and today's calendar cell show `Xh MMm`, ticking locally.
- Auto mode: settings `startTime` + `workNorm` (default 08:30) replace `endTime`; settings show the
  expected end of day. Check-out only after the norm, with norm re-check and random delays.
- The norm counts from the real first interval (manual check-in in the plugin or on the site).
- Auto marks switch on the main panel; "open site" link to wplan.
- Calendar: holiday vs personal day off; absences from `personalAbsences` with English names
  (`vacation` in full), every mark in the legend, runs listed under the calendar.

## How it was solved

- Pure helpers in `schedule.ts`: `planDay(start, norm)`, `recheckAt`, `alignPlan`; worker `replanOut`,
  `syncPlan`; tests with fixed `now`/`random`.
- wplan fields found by probing GraphQL validation errors (introspection disabled).
- Verified with tests, `tsc`, `orca plugin check` and a live panel shot (vacation 23-31 shown).

## What could be better

- First fix counted the norm only from manual check-ins in the plugin; the owner had checked in elsewhere.
  Should have derived the plan from wplan intervals from the start.
- First absence fix used `absenceReasonId` on report days without checking that vacation days are in the
  report at all. A live look at the data would have caught it earlier.
- `orca plugin shot --scenario` captured the Orca window, not the panel; dev-watch shot worked.

## Durable lessons

Promoted to `decisions/lessons.md`: 1 (vacation not in report), 2 (probe API), 3 (plan follows
reality), 4 (no re-roll on refresh), 6 (see the panel), 7 (toggle on main panel).

## Open

- Unknown whether `personalAbsences(startDate, endDate)` returns absences that start in the previous month.
- No end-to-end worker test of the auto check-out re-check; covered by `recheckAt`/`alignPlan` tests.

## 2026-12-22: auto check-in after the network comes back

- Cause: offline errors used up the 3 attempts, and past `outAt` `due()` never returned `in` again.
- Fix: `OfflineError` in `wplan.ts`, `due()` puts the missed `in` first, intervals of today cancel it.
- `fitsDay` blocks a late auto check-in whose check-out would fall past midnight.
- Verified with worker tests on a stubbed transport; not tried live with the VPN off.
