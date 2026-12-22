# Lessons

1. **wplan leaves vacation days out of `personalReportDays`** (it lists only days with a norm). A
   missing day is not necessarily a weekend; ask `personalAbsences` for vacation and sick leave.
2. **Probe the API with validation errors.** Introspection is off, but Apollo's "Did you mean" works
   without auth. See `.github/architecture/wplan-api.md`.
3. **Plans must follow reality.** Settings describe the intended day; wplan intervals describe the real
   one. Re-derive the plan from intervals whenever they are already fetched.
4. **Do not re-roll randomness on refresh.** Keep a stored time when it is still inside the valid window,
   or the expected check-out jumps on every Refresh.
5. **wplan times are wall clock in the wplan zone.** Convert with `wallToEpoch(…, timeZone)`; plan times may
   be on the local or the wplan clock (`scheduleZone`).
6. **See the panel before claiming UI work done.** `orca plugin dev watch . --check --shot` gives a PNG with
   live data; `orca plugin shot --scenario` may capture the whole window instead.
7. **Vague UI wording from the owner** ("кнопка ауто маркс не отображается") meant a missing control on the
   main panel, not a rendering bug: put frequent toggles where the owner looks.
8. **No network is not a failed attempt.** Three tries a minute apart burn out before the VPN is up;
   only an answer from wplan counts against the limit, and a missed check-in stays due all day.
