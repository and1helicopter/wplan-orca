# Rules

1. No periodic wplan requests. Allowed triggers: panel open, Refresh, login, manual mark, a due auto mark.
2. Auto check-out only after the norm is worked per wplan intervals; otherwise re-check after the rest
   plus 1 min plus random(spread). No tight retry loops.
3. The norm counts from the real first interval of today (`alignPlan`), not from the configured start.
4. Auto marks only on a working day and only when `startOrFinishDayButtonState` matches the action;
   a mismatch marks the action done for the day.
5. After 3 failures an auto mark is dropped for the day and the user is notified.
6. Password and cookies live in Orca secrets only.
7. No runtime dependencies; the worker uses Node built-ins typed in `src/node.d.ts`.
8. Optional wplan data must not break the panel: fetch it with a fallback to empty.
