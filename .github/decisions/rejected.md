# Rejected

| Approach | Why rejected |
|---|---|
| Worker refreshes `state()` every 5 minutes | Needless load on wplan; the panel timer can tick locally. Refresh is a button. |
| `RelativeTime format="duration"` for worked time | Showed seconds/odd format; owner wants hours and minutes. Compute with the `now` atom. |
| Fixed check-out time setting (`endTime`) | Check-out must follow the work norm and the real start, not the clock. |
| Counting the norm from the configured start | Wrong when the day was started by hand at another time. |
| Absence reasons from `reasons` + `absenceReasonId` on report days | Vacation days are not in the report at all; `personalAbsences` carries the name directly. |
| Treating any `absenceReasonId` as a non-working day | A partial absence can still have a norm; only `isAbsence` stops auto marks. |
| Russian reason names in calendar cells | Owner wants the calendar in English. |
