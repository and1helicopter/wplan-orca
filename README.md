# wplan marks

Orca plugin for https://wplan.office.lan: check in and out from the right sidebar, see the month
calendar (working days, days off, holidays, absences, marked times), and let it mark by itself on
working days while Orca is open.

- Panel `wplan`, one page: Check in / Check out, Auto marks switch, link to the site, month calendar, log. The gear button opens the
  settings: auto marks on/off (off by default), check-in time, work norm (default 08:30), spread in
  minutes, account (password goes to Orca secrets). The settings show the expected end of day.
- Auto check-in lands in `[start, start + spread]`. The first check-out attempt is at
  `check-in + norm + random(spread)`; it reads today's intervals once, and if the norm is not worked
  yet it waits the rest plus 1..spread+1 minutes and tries again. No polling in between.
- When wplan already has an interval today (started by hand, here or on the site), the plan follows
  it: check-in is the first interval, check-out comes once the norm is worked from that real start.
- The panel loads wplan when opened and by the Refresh button; "Worked today" ticks locally.
- The times are on the clock picked in the settings: this computer or the time zone set in wplan
  (`WorkerStartInfo.timeZoneIanaName`); each time shows its value in the other zone. wplan returns
  marks as wall-clock times of its zone, so the "Worked today" timer converts them with that zone.
- Working days are the days `personalReportDays` lists (only days with a work norm); a day it does
  not list is a day off.
- Calendar marks: work, off (weekend), hol (holiday), dayoff (personal day off) and absences from
  `personalAbsences` (wplan leaves vacation days out of the report), named in English (`vacation`,
  `sick`, `trip`, ...). The legend lists every mark; runs like `23-31: vacation` are listed below.
- Auto marks happen only on a working day of the wplan calendar, only when the wplan button is in
  the matching state, and each one shows a notification.
- A missed check-in (no network or VPN, Orca closed) is made as soon as possible on the same day, however
  late, unless wplan already has an interval today. The norm is then counted from that moment.
- No auto check-in when `now + norm + spread` passes midnight (after 15:19 for 08:30 and 10 min): it would
  stay open overnight. A notification asks to check in by hand.
- Without a network the mark is retried every minute and reported once; after three other failures it
  is dropped for the day.
- Requests are the same GraphQL calls the page makes (`/ru-RU/api/graphql`), with Firefox headers
  and the page's session cookie. The corporate CA is taken from the Windows certificate store.

## Develop

```sh
orca plugin test . --json
orca plugin check . --json
orca plugin dev watch . --check --shot ./.orca/shots --json
npx -p typescript tsc -p .
```
