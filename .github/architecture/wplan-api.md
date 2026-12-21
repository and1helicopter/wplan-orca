# wplan GraphQL API

Endpoint `POST https://wplan.office.lan/ru-RU/api/graphql`. Same calls the web page makes.
Auth: session cookie from `jwtLogin`; `INVALID_TOKEN` (errorCode 16) or HTTP 401 -> re-login once.
TLS: corporate CA from the Windows store (`tls.getCACertificates('system')`).

## Operations used

| Operation | Purpose | Fields |
|---|---|---|
| `Login` (mutation `jwtLogin`) | Sign in as `login@office.lan`, `source: 1` | `_id fio login` |
| `GetCurrentUser` | Session check, user name | `currentUser { fio }` |
| `StartOrFinishButtonState` | Which button wplan shows | `isVisible isStart` |
| `StartOrFinishDay` (mutation) | Check in (`isStart: true`) / out | Boolean |
| `WorkerStartInfo` | wplan time zone | `timeZoneIanaName` |
| `PersonalIntervalsForDate(date)` | Today's work intervals, wall clock of the wplan zone | `startTime endTime` (null while running) |
| `PersonalReportDays(pageSize, currentPage, startDate, endDate)` | Days with a work norm only | `date isHoliday isHolidayByCalendar isPersonalHoliday isAbsence startTime endTime` |
| `PersonalAbsences(pageSize!, currentPage, startDate, endDate)` | Vacation, sick leave... (not in the report) | `id startDate endDate reasonId reasonName` |

## Known but unused

- `PersonalReportDays`: `dayType` (Float), `presenceType` (Float), `absenceReasonId`, `workingTime`, `totalTime`.
- Root: `reasons { id name }` (absence reasons, type `AbsenceReason`), `absenceRequestOne`,
  `absenceRequestValidate`, `absenceRequestDecisions`, `personalAbsencesColumns`, `personalAbsencesInfo`,
  `personalPresenceReport`, `presenceReport`, `holidayCalendar(id!)`, `calendar`.

## How to find fields

Introspection is disabled, but validation runs before auth and Apollo suggests names:

```sh
curl -sk -X POST https://wplan.office.lan/ru-RU/api/graphql -H "Content-Type: application/json" \
  -d '{"query":"query { personalAbsences(pageSize: 1) { data { reason } } }"}'
# -> Cannot query field "reason" on type "PersonalAbsences". Did you mean "reasonId"?
```

`INVALID_TOKEN` in the answer means the query is valid; `must not have a selection since type "Float"`
reveals a scalar; a missing required argument is named in the error.
