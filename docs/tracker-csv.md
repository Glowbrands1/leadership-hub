# Quarterly Tracker: import

The tracker is filled from the **JB & Associates Quarterly Tracker** app's JSON export with the admin
**Import from Quarterly Tracker export** button on `/meetings/tracker` (no CSV). The file is read in the browser, a
preview lists what it contains and what it replaces, and confirming makes one normal versioned save: the version it
replaces stays in History and can be restored.

The tracker document keeps the export's shape (see `src/lib/tracker/v2.ts`): `settings`, `quarters`, `rocks`, `goals`
(with per-quarter `checkins`), `years` (with `measurables[].q["1".."4"]`), `teamhealth`, `issues` and
`plan.threeyear` / `plan.reference`. Figures are kept as typed ("$10.7M", "19,685", "$8,192,303 YTD") and read with
the app's own `num()` rule for the math. The export's `plan.core` (vision, mission, values, marketing by brand) belongs
to the Business Plan page and is imported there in a separate step.

Real company data never goes into this repository: tests and fixtures use synthetic "Example …" values only.
