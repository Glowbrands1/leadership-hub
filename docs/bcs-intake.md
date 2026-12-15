# BCS nightly upload: `POST /api/reporting/bcs-intake`

The nightly BCS report build on the report server produces `BCS_Finished_Report_YYYY-MM-DD.xlsx` and uploads it here, so
Financials (BCS YTD Revenue card, Comp Report → Buff City Soap, Sales Totals → Buff City Soap) updates without a hub admin
importing it by hand. The manual **Import BCS reports** on Financials is unchanged and still works.

Only that one workbook. The other files in the nightly upload set (Labor Review, Production, Production & Waste Events,
`woven_scheduled_hours_*.csv`, `woven_labor_plan.csv`) are for Ask Bubbles and are not accepted here.

## What the route does

1. Answers **404** unless `BCS_INTAKE_SECRET` (32+ characters) and the Hub's database settings
   (`LEADERSHIP_HUB_SUPABASE_URL`, `LEADERSHIP_HUB_SUPABASE_SECRET_KEY`) are set: as if it did not exist.
2. Checks `Authorization: Bearer <key>` (constant-time). Wrong or missing: **401**. Ten wrong keys from one caller within
   15 minutes: **429** for the rest of that window (per server instance).
3. Reads the workbook with exactly the same checks and parser as the admin import (`src/lib/bcs/prepare.ts`): `.xlsx` only,
   at most 3 MB (**413**), the zip / macro guard, the BCS parser, the seven stores. A file it refuses: **422** with the
   parser's message.
4. Saves it with one database function, `public.bcs_figures_import_machine` (service role only). The same file again
   (same SHA-256) answers `"duplicate"` and changes nothing, so a retry is always safe. Database failure: **500**.

Success (no figure is ever returned):

```json
{ "ok": true, "status": "imported", "asOf": "2026-12-13", "sheets": ["DailySummary Daily", "DailySummary WTD", "DailySummary PTD", "DailySummary YTD", "Daily Data"], "stores": 7, "skipped": [] }
```

Every answer is JSON with `Cache-Control: no-store`.

## Calling it from the report server

Keep the key in the server's environment (here `BCS_INTAKE_SECRET`), never in a script or a log. Raw body, with the file name
in `X-File-Name`:

```bash
curl -sS --fail-with-body -X POST "https://<hub host>/api/reporting/bcs-intake" \
  -H "Authorization: Bearer $BCS_INTAKE_SECRET" \
  -H "Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" \
  -H "X-File-Name: BCS_Finished_Report_2026-12-13.xlsx" \
  --data-binary @BCS_Finished_Report_2026-12-13.xlsx
```

Or multipart, field `file`:

```bash
curl -sS --fail-with-body -X POST "https://<hub host>/api/reporting/bcs-intake" \
  -H "Authorization: Bearer $BCS_INTAKE_SECRET" \
  -F "file=@BCS_Finished_Report_2026-12-13.xlsx"
```

Check the set-up first (true/false only; 404 while the secret is unset):

```bash
curl -sS "https://<hub host>/api/reporting/bcs-intake" -H "Authorization: Bearer $BCS_INTAKE_SECRET"
```

```json
{ "ok": true, "secretSet": true, "databaseSet": true }
```

Retry on 429, 500 or a network error (sending the same file again is safe); do not retry 401, 413 or 422.

## Turning it on (approved by Pau, 15 Dec 2026)

1. ~~Apply the migration~~ Done 15 Dec 2026: `supabase/migrations/20270103120000_bcs_figures_machine_intake.sql` is applied to
   the Leadership Hub Supabase project as `bcs_figures_machine_intake`. Rollback:
   `supabase/rollbacks/20270103120000_bcs_figures_machine_intake_rollback.sql`. Tests: `supabase/tests/run_bcs_figures_machine_intake_tests.sh`.
2. In Vercel (project `leadership-hub`, Production), add `BCS_INTAKE_SECRET` = a new random value (`openssl rand -hex 32`),
   server-only (never `NEXT_PUBLIC_`), and redeploy. Give the same value to the report server's environment.
   `LEADERSHIP_HUB_SUPABASE_SECRET_KEY` is already set for the AI Training sync.
3. Run the GET check above, then let the nightly build upload.

To turn it off, remove `BCS_INTAKE_SECRET` from Vercel and redeploy: the route answers 404 again.
