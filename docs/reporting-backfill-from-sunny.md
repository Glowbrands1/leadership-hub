# One-time backfill: Ask Sunny's Comp Report history into the Hub

Status: **DRAFT. Nothing has been applied.** Paulyne wants real Sun Tan City numbers on Financials and Home now, from the Comp Report only,
before email forwarding is switched on. Ask Sunny already holds that history, so it is copied once, through the same reviewed ingest
function the emails will use (`reporting.ingest_report`), so every guard applies.

## What is copied

From the Ask Sunny project (read-only SELECTs): tables `comp_sales_facts`, `salons`, `report_periods`, `report_metrics`, `salon_period_attributes`.
Only **live** facts (`superseded_by_ingestion_id is null`), only the **15 approved salons** (the same numbers as the approved salon map), only
metric codes in the Hub's reviewed vocabulary (40, checked by a test against the migration).

| Ask Sunny sheet (`source_sheet`) | Hub sheet key | What it holds |
|---|---|---|
| `CompReport(MTD) vs 2024` | `mtd` | 8 measures, this year vs 2024, each with % change vs 2024 |
| `CompReport(MTD)` | `rolling` | 4 measures (EFT Revenue, Total Revenue, Total Tans, Unique Tanners) this year vs 2025 with % change, plus Total Revenue and Total Tans for the last 3, 6, 9 and 12 months (current, prior, % change) |
| `CompReport(YTD)` | `ytd` | 8 measures this year vs 2025 with % change (Spa Sessions only on the first date) |

Per report date and sheet, one payload. Descriptors (Rank, Quintile, DMA, pricing plan ...) from `salon_period_attributes` for month-to-date dates
ride with that date's `rolling` payload, only the keys the Hub's ingest allows. **District and region are never sent** (in the source they hold a
manager's personal name). Each payload's file hash is a deterministic stand-in, so running it twice is harmless (`already_ingested`), and a real
later email for the same date and sheet **supersedes** the copied rows (marks them, never deletes).

## Files

- `docs/reporting-backfill-from-sunny.sql`: the payload query (marked), and three read-only report queries (A counts, B what does not map, C YTD check).
- `tools/reporting-backfill.mjs`: runs it. Dry run by default (one transaction, rolled back); `--apply` needs `REPORTING_BACKFILL_APPROVED=yes`.
  Reads Ask Sunny in a READ ONLY session; prints counts only (no figure, salon name or number).
- Tests: `supabase/tests/run_reporting_backfill_tests.sh` (synthetic Ask Sunny tables in a throwaway Postgres: payload shape, exclusions, ingest,
  idempotency, supersede, descriptors, the script's dry run and apply) and `src/lib/reporting/backfill-contract.test.ts` (vocabulary, salons, sheet keys).

## How to run it (after Paulyne approves)

1. **Dry run in a rolled-back transaction**, either way:
   - the script: `SUNNY_DB_URL=... REPORTING_INGEST_DB_URL=... node tools/reporting-backfill.mjs` (`SUNNY_DB_URL` should be a role with only SELECT on the five tables);
   - or by hand: run the payload query on Ask Sunny, then in the Hub project `begin; select reporting.ingest_report('<payload>'::jsonb); ... rollback;` for each of the 29 rows.
2. Expect the totals in "Dry-run result" below, `unmapped=0`, `failures=0`.
3. Apply: the same with `REPORTING_BACKFILL_APPROVED=yes ... --apply` (one transaction: all 29 payloads or none).

### Loading only the sets not applied yet (rolling 2026-10-31, mtd 2026-09-17)

Simplest safe way: one run by someone who holds both connection strings (read-only Ask Sunny role + the `reporting_ingest` hub role), using `--only`:

```
SUNNY_DB_URL=... REPORTING_INGEST_DB_URL=... node tools/reporting-backfill.mjs --only rolling:2026-10-31,mtd:2026-09-17     # dry run, rolled back
REPORTING_BACKFILL_APPROVED=yes SUNNY_DB_URL=... REPORTING_INGEST_DB_URL=... node tools/reporting-backfill.mjs --only rolling:2026-10-31,mtd:2026-09-17 --apply
```

Each selected set goes through `reporting.ingest_report` whole, in one transaction (both sets or neither). The already-applied YTD 2026-10-31 is not selected and is never touched (it would only report `already_ingested`). A selector that matches nothing stops the run. The run prints counts only. Expect 540 and 352 facts.

## Dry-run result (read-only SELECTs on Ask Sunny, 2026-11-03; counts only, no figures were copied anywhere)

| Hub sheet | Report dates (payloads) | First to last | Facts |
|---|---|---|---|
| `mtd` (vs 2024) | 7 | 2026-08-27 to 2026-09-17 | 2,464 (352 per date) |
| `rolling` | 18 | 2026-08-27 to 2026-10-31 | 9,720 (540 per date), plus 270 descriptor rows (15 salons x 18 dates) |
| `ytd` | 4 | 2026-07-31, 08-31, 09-30, 10-31 | 1,300 (355 on 07-31, 315 on each later date) |
| **Total** | **29** | | **13,484** |

- **13,484 live facts in, 13,484 sendable: nothing fails to map.** No unapproved salon (the 15 live salons are exactly the 15 approved numbers), no sheet
  other than the three, no metric code outside the Hub's 40, no missing value, no implausible basis year, no duplicate live key. (Superseded history is
  not copied: 24,476 rows in total, 13,484 live.)
- **Descriptors:** 270 rows, every one with a revenue rank and quintile; no value that looks like a formula, none longer than 80 characters.
- **Not copied by design:** district and region labels; superseded rows; 2019 basis rows (none are live).
- **YTD, current vs last year, total revenue and % change:** exists for **every** YTD date including the latest, **2026-10-31**: 15 salons have Total Revenue
  for 2026, 15 for 2025, and 15 have the % change vs 2025. Basis years on the YTD sheet are **2026 and 2025 only**: there is **no YTD vs 2024**.
- **2024 basis:** only the `mtd` ("vs 2024") sheet, 2024 and 2026, for 8 measures, ending **2026-09-17** (Ask Sunny's workbook moved to the 2025 comparison
  after that date). **MTD vs 2025** (the `rolling` sheet) runs to 2026-10-31 but for 4 measures only (EFT Revenue, Total Revenue, Total Tans, Unique Tanners).
- Missing facts are absent, never zero (for example Spa Sessions % change exists for only 7 of 15 salons on the vs 2024 sheet).

## What Ask Sunny's Comp Report shows (so the Hub's Financials store view can match it)

Ask Sunny calls this page **Salon Performance** (`/reports/salon-performance`; source: `src/app/(app)/reports/salon-performance/page.tsx`,
`src/features/reports/salon-performance/*`, `src/lib/reporting/read/windows.ts`, `views.ts`, `filters.ts`, public repo at commit 5d63e7c).

1. **Filters, in order:** Period (a report date), Window (the comparison), History, Metric, Salon (plus the "canonical" filters, see `canonical-filters.tsx`).
   Windows and their labels: `Current MTD` (no comparison), `vs 2024`, `vs 2025` (year comparisons: choosing one chooses the sheet), `Last 3 Months`,
   `Last 6 Months`, `Last 9 Months`, `Last 12 Months` (rolling). Column labels for a year comparison are the two years ("2026", "2024"); for a rolling
   window they are "Current year, last 3 months" and "Prior year, last 3 months".
2. **Headline measures** (the KPI row, in this order, with the salon count and the named comparison on each card, "Unavailable" with a reason when
   missing): **Total Revenue, EFT Revenue, Total Tans, Unique Tanners**. On the rolling sheet only Total Revenue and Total Tans are offered.
3. **Metric selector** (the order of the catalogue): **OTC Revenue, EFT Revenue, Total Revenue, UV Tans, Sunless Tans, Spa Sessions, Unique Tanners, Total Tans.**
4. **"{Metric} by salon" table, columns in order:** **Salon** (store number then store name; district label underneath in Ask Sunny, not in the Hub),
   **{current year}**, **{comparison year or "Prior year ..."}**, **Change** (percent; coloured only for a measure that is behind), **Rank** (shown as `#n`, the
   source's revenue rank), **Quintile** (chip). Absent values read "Unavailable", never zero. The comparison and Change columns appear only when the window has a comparison.
5. Then "Strongest and weakest movers" and a per-salon "Salon detail". Formatting: currency, counts and percent via Ask Sunny's own formatter
   (percent values are stored as fractions: 0.0412 is 4.1%).

The Hub already stores everything that table needs: current, comparison and % change per measure and window, and Rank and Quintile (as descriptors
`revenue_rank`, `quintile_group`). What the Hub does **not** have: district labels (by decision), and Ask Sunny's "History" and "movers" views.

## Things to know before applying

- The project Paulyne's team pointed at is named **"Ask Sunny Dev"** (ref `rbkylaavthsjepsczccv`). Confirm it holds the live Comp history (it matches the counts QA quoted: 9,720 + 2,464 + 1,300 live rows).
- These are **recipient-slice** figures of 15 salons: never present them as company totals. The Reporting tab and Home already say how many salons a sum covers.
- Backfilled rows carry sender `sunny-backfill` and the time of the backfill as "received"; the figures' own date is the report date.
- Reporting's date picker defaults to the newest date across sheets; for 2026-10-31 the `mtd` (vs 2024) sheet is empty (it stops at 09-17), so the Comp tab opens on
  "Month to date" with no rows until a different sheet is chosen. Small UI fix for the Financials/Reporting view: default the sheet to one that has data for the chosen date.
- The real email flow currently attaches descriptors (Rank, Quintile) only to the "vs 2024" sheet; Ask Sunny's newer workbook (rolling sheet only)
  would then arrive without them. Small parser-adapter fix to make before email forwarding is switched on: attach descriptors to the rolling sheet too.
