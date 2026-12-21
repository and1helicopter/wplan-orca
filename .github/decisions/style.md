# Style

## Code

- Smallest complete change; reuse `schedule.ts` helpers before adding new ones.
- Pure functions take `now` and `random` as parameters for tests.
- Settings: add to `orca-plugin.json`, `Settings` + `settings()` in the worker, `draft` + `loadSettings` +
  `saveSettings` in the panel, and the worker/panel test fixtures.

## Comments

Avoid comments. Write one only where the code would be read wrong without it, 1-3 lines. A member that
needs one gets a JSDoc `/** */` comment, not a free-form one. Rationale and history go to `.github/`,
never into the source.

## UI text

- English only in the panel, calendar, legend and logs. wplan's Russian reason names go through `REASONS`.
- Full words where they fit (`vacation`); short forms elsewhere, each explained in the legend.
- Times as `HH:MM`, durations as `Xh MMm`, estimates with `~`.

## Talking to the owner

Russian, short, results first; say what was not verified (live wplan vs tests).
