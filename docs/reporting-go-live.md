# Reporting go-live checklist (for Paulyne)

Names only: no secret value belongs in this file, in chat, in a commit or in a log. Nothing on branch `claude/hub-reporting-build`
is released until steps 1 and 3 are done and you have approved the salon map. Nothing here is applied or deployed yet.

## Order

1. **Resend step 0 (10 minutes).** In the Resend dashboard add a second webhook for `email.received` (the hub's preview address, or a
   throwaway receiver). Send one test mail through the existing forward. Both webhooks must show a delivery. If not: fallback A2 (the Outlook
   rule forwards to two addresses; set `REPORTING_EXPECTED_RECIPIENT`). Also make a Resend API key just for the hub (so it can be revoked alone).
2. **Review and apply the database drafts** (`supabase/migrations/20261120120000`, `...100`, `...200`) to a Supabase branch first, run the
   branch checks at the top of `supabase/tests/reporting_test.sql`, then production. Then, in the Supabase dashboard, set the password of the
   `reporting_ingest` role (never written anywhere else).
3. **Salon map.** Supply the list: hub salon code, Sunny salon number, exact store name(s) as the reports spell them, company. It is loaded
   by reviewed SQL into `reporting.salon_map` and `reporting.salon_aliases`. Until a salon is in it, its figures are "not shown" (never guessed).
   Today the hub knows only the 15 JB and Associates salons; other companies need rows too.
4. **Vercel variables** (Preview and Production get DIFFERENT values; mark Sensitive): `REPORTING_RESEND_WEBHOOK_SECRET`,
   `REPORTING_RESEND_API_KEY`, `REPORTING_INGEST_DB_URL` (the `reporting_ingest` connection string, must carry `sslmode=require`),
   `REPORTING_FAMILIES_ENABLED` (`comp_report,sales_totals,spa_engagement`), `REPORTING_APPROVED_SENDERS`, `REPORTING_SALES_TOTALS_SENDERS`,
   `REPORTING_SPA_ENGAGEMENT_SENDERS` (the exact sender addresses; read them from Sunny's project settings and enter them yourself),
   optional `REPORTING_EXPECTED_RECIPIENT`. Leave `REPORTING_SHOW` unset (off).
5. **Test with a synthetic workbook** on Preview: point a test Resend webhook at the Preview URL, send a synthetic file from an approved test
   address. Expect the route to answer `processed`; facts appear in the database; the Reporting tab stays hidden.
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
