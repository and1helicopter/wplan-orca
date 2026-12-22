# Conventions

## Layers

| Layer | File | Rule |
|---|---|---|
| Contract | `src/protocol.ts` | Types shared by panel and worker; `declare module 'orca'` maps requests and events. New fields optional when old fixtures should keep working (`Day.isDayOff?`, `Day.reason?`). |
| Pure logic | `src/schedule.ts` | No I/O, takes `now` and `random` as arguments so tests are deterministic. |
| Transport | `src/wplan.ts` | Only file that knows GraphQL; the `Transport` function is swapped in tests. |
| Worker | `src/worker.ts` | Orca storage/settings/secrets, the tick, request handlers, commands. |
| Panel | `src/panel.tsx` | Atoms + components; calls the worker with `plugin.request`, never wplan. |

## Data flow

- Panel `setup` -> `wplan.state` once -> `State` (user, button, today's intervals, plan, zone, log).
  Then `wplan.calendar` for the month. Refresh button repeats `wplan.state`.
- Worker posts `wplan.changed` after an auto mark; the panel replaces its state.
- "Worked today" ticks in the panel: `worked(intervals) + (now - openSince)` with the 15 s `now`
  atom. No requests.
- Status bar text from `status()`: `wplan: in HH:MM`, `out ~HH:MM`, `done for today`, `auto off`.

## Auto-mark algorithm

```
planDay(now, start, norm, spread, zone)
  inAt  = start (wall clock of zone) + random(0..spread)
  outAt = inAt + norm + random(0..spread)        # first attempt, not a fixed time

alignPlan(plan, intervals, ...)                  # on every state(), manual check-in, skipped auto check-in
  intervals empty   -> plan unchanged
  inAt = first interval start
  open interval     -> outAt = max(earliest, now) + 1 min + random(spread)
                       unless current outAt is already in [earliest, earliest + spread + 1 min]
  earliest = now + norm - worked

tick (every 60 s, wplan only when due(now, plan, done) is set)
  due: 'in' while not done and now >= inAt (even past outAt), then 'out' when now >= outAt
  not a working day            -> done in/out, log
  'out': replanOut -> recheckAt(now, worked, norm, spread)
         not reached           -> store new outAt, log "next attempt at", return
  button mismatch              -> mark action done; 'in' also aligns the plan to the real start
  'in' and today has intervals -> same as a mismatch: a finished day offers Start again
  else                         -> markNow, notify
  'in' and !fitsDay(now, ...)  -> done in/out, log and notify: the check-out would fall past midnight
  OfflineError (no answer)     -> retry next tick, log and notify once, failures unchanged
  other error                  -> failures++, give up after 3
```

`done` and `plan` are per local date; `plan.key` = `start|norm|spread|zone` — a settings change
rebuilds the plan.

## wplan client

- Every call goes through `call()`: one re-login on an auth error, then retry.
- Browser-like headers (Firefox UA, Origin, Referer, X-Xsrf-Token, traceparent) and the session cookie.
- Optional data (`personalAbsences`) is fetched with `.catch(() => empty)` so the calendar still works.
- Dates: wall-clock strings sliced to `YYYY-MM-DD`; strings with a zone go through `localDate`.

## Calendar

- `dayStatus`: absence > dayoff (`isPersonalHoliday` without `isHolidayByCalendar`) > holiday > work;
  a day not in the report is `off` (weekend).
- Cell text: start time, else English short of the reason (`REASONS`), else status short.
- `LEGEND` lists every status and every reason once (deduped by short form).
- `offRanges` lists runs of same-label non-working days under the calendar: `23-31: vacation`.

## Tests

- `orca/testing`: `test`, `assert`, `mockHost`, `mount` (panel), `mountWorker` (worker).
- Worker tests stub the network with `main.useTransport(fn)`; reply per `operationName`.
- Pure logic tests pass fixed `now` and `random` (`() => 0`, `() => 0.999999`).
- Panel `find({ text })` for labels; `toggle({ label })`, `type`, `select`, `press` for input.
- `src/panel.check.ts` scenarios (`fresh`, `working`) feed `orca plugin check` and shots.

## Comments

JSDoc `/** */` one-liners on exported functions and non-obvious members; `//` only for a why the code
cannot show. Rationale lives in `.github/`.
