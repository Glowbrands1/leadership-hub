# Quarterly Tracker: CSV shape (for a later import)

The tracker stores one row per measurable. An import is **not built yet**. Once the tracker spreadsheet is found,
a small follow-up can read a CSV with the columns below and save it through the same admin-only, version-checked
save as the Edit screen. Every import is then a normal version in History, and Restore can undo it.

One header row, one measurable per row. Empty cells mean "no value".

| Column | Example (synthetic) | Meaning |
|---|---|---|
| `measurable` | Example measurable A | Name shown in the tracker and the report |
| `unit` | `currency` | `number`, `currency` (dollars) or `percent` |
| `kind` | `ytd` | `ytd` = adds up over the year (revenue, transactions); `level` = a count at a point in time (salons, members) |
| `higher_is_better` | `true` | `true` or `false` |
| `baseline_year` | 2025 | The year the baseline is from |
| `baseline` | 1000 | The baseline value |
| `year` | 2026 | The year of the annual target and the quarterly actuals |
| `annual_target` | 1200 | The year's target |
| `long_target_year` | 2028 | The 3-year target's year |
| `long_target` | 2000 | The 3-year target |
| `q1_value`, `q2_value`, `q3_value`, `q4_value` | 280 | The actual for each quarter (year to date for `ytd`) |
| `q1_as_of`, `q2_as_of`, `q3_as_of`, `q4_as_of` | 2026-03-31 | The date each actual was true on (YYYY-MM-DD) |
| `footnote` | Synthetic example row. | Shown under the name |

The names are snake_case forms of the stored fields in `src/lib/tracker/tracker.ts` (`name`, `unit`, `kind`,
`higherIsBetter`, `baselineYear`, `baseline`, `year`, `annualTarget`, `longTargetYear`, `longTarget`,
`actuals.Q1.value` / `actuals.Q1.asOf` … `footnote`).

Worked out, not imported: % of goal, the pace chip, rock completion by quarter (from the Leadership L10's rocks),
and (later) the 3-year glide path.
