# Reporting go-live checklist (for Paulyne)

Names only: no secret value belongs in this file, in chat, in a commit or in a log. Nothing on branch `claude/hub-reporting-build`
is released until steps 1 and 3 are done and you have approved the salon map. Nothing here is applied or deployed yet.

> Scope for now: Ask Sunny's emails only (the 15 Sun Tan City salons). Buff City Soap / Bubbles is not mapped (no schema change); the design stays open for a later source (one more sender list and a location key; see `docs/reporting-salon-map-seed.sql`). The plain-language version of this page is `docs/reporting-turn-on.md`.

## Status (2026-11-02)

**Done on production:** the three database drafts were approved by Paulyne and applied (the role and the ingest function went in as two migrations, `reporting_ingest_role` and `reporting_ingest_function`; one line of migration 2, an `alter role ... nosuperuser ... connection limit 5`, was dropped because Supabase refuses it for a non-superuser and `create role` already sets those attributes), the 15 approved salon-map rows were loaded, and a rolled-back synthetic ingest test behaved as designed. Checked afterwards: the role is not a superuser, has no bypassrls, replication, createdb or createrole, does not inherit, can log in, has a connection limit of 5, and has no password yet.

**Still to do, in this order:** (1) set the `reporting_ingest` password in the Supabase dashboard (Paulyne); (2) the Vercel values (Paulyne, names below); (3) merge and release of the code (the QA session; the tab stays hidden while `REPORTING_SHOW` is off); (4) the Resend webhook and its test (Paulyne). Steps 2 and 3 of the Order below are therefore done.

## Order

1. **Resend step 0 (10 minutes).** In the Resend dashboard add a second webhook for `email.received` (the hub's preview address, or a
   throwaway receiver). Send one test mail through the existing forward. Both webhooks must show a delivery. If not: fallback A2 (the Outlook
   rule forwards to two addresses; set `REPORTING_EXPECTED_RECIPIENT`). Also make a Resend API key just for the hub (so it can be revoked alone).
2. **Review and apply the database drafts** (`supabase/migrations/20261120120000`, `...100`, `...200`) to a Supabase branch first, run the
   branch checks at the top of `supabase/tests/reporting_test.sql`, then production. Then, in the Supabase dashboard, set the password of the
   `reporting_ingest` role (never written anywhere else).
3. **Salon map: the 15 Sun Tan City salons were APPROVED by Paulyne on 2026-11-02** (codes verified to exist in `salon.salons` and names to match Sunny's, read-only; STEP 1 of the seed file stays as the final check before loading). It is loaded by reviewed SQL. Original wording: supply the list: hub salon code, Sunny salon number, exact store name(s) as the reports spell them, company. It is loaded
   by reviewed SQL into `reporting.salon_map` and `reporting.salon_aliases`. Until a salon is in it, its figures are "not shown" (never guessed).
   Today the hub knows only the 15 JB and Associates salons; other companies need rows too.
4. **Vercel variables** (Preview and Production get DIFFERENT values; mark Sensitive): `REPORTING_RESEND_WEBHOOK_SECRET`,
   `REPORTING_RESEND_API_KEY` (must be a Full access Resend key: the route calls `GET /emails/receiving/<id>/attachments`; Resend documents Sending access as "can only send emails"), `REPORTING_INGEST_DB_URL` (the `reporting_ingest` connection string, must carry `sslmode=require`),
   `REPORTING_FAMILIES_ENABLED` (`comp_report,sales_totals,spa_engagement`), `REPORTING_APPROVED_SENDERS`, `REPORTING_SALES_TOTALS_SENDERS`,
   `REPORTING_SPA_ENGAGEMENT_SENDERS` (the exact sender addresses; read them from Sunny's project settings and enter them yourself),
   optional `REPORTING_EXPECTED_RECIPIENT`, optional `REPORTING_ATTACHMENT_HOSTS` (a strict allow-list of the download host, once you have seen it in a real delivery),
   optional `REPORTING_INGEST_DB_CA` (PEM of the database's certificate authority: the connection always verifies the server certificate, so if the
   pooler's certificate is not publicly trusted the first test fails until this is set). Leave `REPORTING_SHOW` unset (off).
5. **Test on Preview with synthetic data only.**
   a. Smoke test of the route (no file, no data): `REPORTING_SMOKE_SECRET='<the preview webhook secret>' node tools/reporting-smoke.mjs https://<preview>/api/reporting/inbound-email --sender <approved test address> --subject "Comp Report smoke test"` (add `REPORTING_SMOKE_BYPASS` if the Preview is behind Vercel's login). Every line must say PASS.
   b. Real path with synthetic files: `SYNTHETIC_OUT=<new folder> npx vitest run src/lib/reporting/make-synthetic.test.ts` writes five invented report files. Email them, one per mail, from an approved test address with the report's subject words, through the same Outlook-to-Resend forward. Expect the route to answer `processed` (the Resend dashboard shows the delivery). The synthetic salons show as "not in mapping" unless you map them; the Reporting tab stays hidden. Remove the synthetic rows afterwards by reviewed SQL (find them by the test sender address and the invented dates). NOTE: the database changes are applied to the real project, so unless the Preview is given a Supabase branch's connection string, these rows land in the real database.
6. **Shadow mode** (2 to 4 weeks): production webhook live, `REPORTING_SHOW` still off. Compare with Ask Sunny weekly using counts and
   checksums only, never figures in chat.
7. **Turn it on:** set `REPORTING_SHOW=on` in Production and redeploy. Only `hub_admin` sees Reporting at first (`reporting_viewer` is defined
   but granted to nobody).

## Roll back

- Hide it instantly: set `REPORTING_SHOW` to `off` (or remove it) and redeploy. The hub keeps ingesting, shows nothing.
- Stop ingesting: disable the hub's webhook in Resend (or remove `REPORTING_RESEND_WEBHOOK_SECRET`: the route then answers "not configured").
  Resend retries for a while; replay any missed mail from Resend afterwards. Ask Sunny is never affected.
- Nothing is deleted by either step; a corrected file marks old rows superseded rather than deleting them.

## What you will see when something is wrong

`Salons not shown: N (not in mapping)` lists the salons to add to the map. A Spa roster salon with no company is counted there too.
A refused delivery is explained on the page in plain words while the previous report stays visible.

## What can go wrong, and what you see

| What happens | What you see | What to do |
|---|---|---|
| A report arrives from an address that is not on the list, or with another subject | Nothing in the hub. Resend shows a delivery answered 200 "ignored". | Check the sender address and subject words; add the address to the matching `REPORTING_*_SENDERS` variable. |
| A salon in the report is not in the salon map | Reporting tab: "Salons not shown: N (not in mapping)" and the list, one line per salon (name-only reports show "store (company)"). | Add the salon to the map (the seed file shows the format). Re-send the report; the new file replaces the old figures for that date. |
| A Spa roster salon has no company in the file | Counted in "Salons not shown" as "Roster salons with no company (skipped)". | Ask the report owner to fill the company; re-send. |
| The report's layout changed (a column moved or renamed) | The latest delivery is refused; the tab says so in plain words and keeps showing the previous report. Resend shows 200 "failed" with a short code (`template_drift`, `unsupported_workbook`). | Nothing is wrong with the hub's data. Tell whoever maintains the parsers; they re-copy the parser from Ask Sunny (`tools/check-sunny-drift.sh`). |
| The hub or the database is down when the mail arrives | Resend shows 503 and retries on its own (immediately, then 5 s, 5 min, 30 min, 2 h, 5 h, 10 h). | Nothing, if it recovers within hours. Otherwise replay the delivery from the Resend dashboard. |
| The same email arrives twice (Resend retry, or a re-forward) | Nothing changes: the same file is recognised and not stored again. | Nothing. |
| A corrected file is sent for the same date | The figures for that date are replaced; the old rows are kept, marked as replaced. | Nothing. |
| A file that is too large, a macro workbook, or a damaged or suspicious archive | Resend shows 200 with `ignored` or `failed` and a short code (`too_large`, `macro_attachment`, `macro_content`, `ratio_too_high`...). Nothing is stored. | Ask for a normal workbook; these should never occur in the real reports. |
| The webhook secret or a setting is wrong | Resend shows 401 (secret mismatch) or 503 "not configured". | Run the smoke test: it says which. Fix the Vercel variable and redeploy. |
| Reporting is switched off (`REPORTING_SHOW` not `on`) | The Reporting tab does not exist for anyone; mail still arrives and is stored. | Set `REPORTING_SHOW=on` and redeploy when you want to see it. |
| Someone who knows an approved sender address forges the From line of an email | The route cannot tell: the sender gate checks the From address, which can be forged (the same trust model as Ask Sunny). Worst case: a fake workbook for a report date replaces that date's figures. Nothing is deleted: the older rows are only marked as replaced, so the real figures can be put back by re-sending the genuine file. | Keep the receiving address private. Normally only one successful delivery per date exists, so a second one for the same date is a signal. The shadow period compares counts with Ask Sunny. Later hardening idea (note only): use Resend's SPF/DKIM verdict if its payload carries one. |
| A mapped salon needs to be deleted in Salon Details | The delete is refused: `reporting.salon_map.salon_code` references `salon.salons` with no "on delete" action, so a mapped salon cannot be removed until its row is taken out of the map. | Remove the salon's `reporting.salon_map` row (and its aliases) first, by reviewed SQL, then delete the salon. Its past figures stay in the reporting tables only if the map row is kept, so decide first whether to keep them. |

### Two connection details

- `REPORTING_INGEST_DB_URL` must use the pooler's **role form**: the user name is `reporting_ingest.<project ref>` (the role, a dot, the Supabase project reference), the pooler host and port from the Supabase dashboard, and `?sslmode=require`. The route always verifies the server's certificate.
- `REPORTING_INGEST_DB_CA` is needed **only if** the first smoke test or delivery fails on TLS verification (the database certificate is not publicly trusted). Leave it unset otherwise.

