# How you turn on Reporting (the one page to follow)

**What you get.** You keep forwarding Elliot's report emails the way you do now. The Leadership Hub reads the attached reports by itself and
shows the numbers on a new **Reporting** tab (Comp Report, Sales Totals, Spa) and on **Home** (real month-to-date Revenue and Tans for the
Sun Tan City salons). It shows which date each report is "as of" and lists any salon it could not place. There is no dashboard yet; this is the
overview. Ask Sunny is not touched and keeps working exactly as before.

**Scope for now: Ask Sunny's emails only (Sun Tan City, 15 salons; the salon list was approved by Paulyne on 2026-11-02).** Buff City Soap is not part of this yet. The design leaves room to add a
Buff City / Bubbles source later without redoing anything (one extra sender list and a location key).

**Where things stand (2026-11-02).** The database changes were approved and applied to production, and the 15 salons are loaded (steps 3 and 4 below are DONE). Nothing is switched on: the Hub reads no email yet and the Reporting tab does not exist. What is left is step 1 (Resend), steps 5 and 6 (password and Vercel values, yours), the release of the code (the Reviewer), and the later steps.

Who does what: **You** = Paulyne. **Reviewer** = the QA session / whoever approves and applies database changes. **Builder** = the Claude coding session.

| # | Step | Who | What you click or do | What you should see |
|---|---|---|---|---|
| 1 | **Tell Resend to notify the Hub too** (10 min) | You | In the Resend website: Webhooks, Add Webhook, event `email.received`, URL = the Hub's Preview address the Builder gives you (`https://<preview>/api/reporting/inbound-email`). Copy the signing secret Resend shows. Send one test email through your normal forward. | Both webhooks (Ask Sunny's and the Hub's) list a delivery for that email. If only Sunny's does: tell the Builder, there is a fallback (forward to a second address). |
| 2 | **Give the Builder the two facts below** | You | Send them in chat (none is a secret). | Builder confirms they are in the checklist. |
| 3 | **Salon list: APPROVED by Paulyne on 2026-11-02** (15 Sun Tan City salons) | Reviewer | Nothing for you to do. The Reviewer re-runs the read-only STEP 1 query in `docs/reporting-salon-map-seed.sql` as a final check just before loading the rows (they already verified all 15 codes exist and the names match Sunny's). | The query lists every one of the 15 codes. |
| 4 | **Database changes: APPROVED and APPLIED to production on 2026-11-02** | Reviewer | Done, with the checks and a rolled-back made-up test. The 15 salons are loaded. | Nothing to do. |
| 5 | **Set the database password** | You | In the Supabase dashboard, Database, Roles: set a password for the role `reporting_ingest`. Copy the connection string it gives (pooler form). | You hold a connection string. Do not paste it anywhere except step 6. |
| 6 | **Enter the settings in Vercel** | You | In the Hub's Vercel project, Settings, Environment Variables: add the names listed in "What you enter yourself" below, mark each **Sensitive**, Preview and Production with **different** values. Leave `REPORTING_SHOW` unset. | The variables show as Sensitive. |
| 7 | **Smoke test the Preview (made-up data)** | Builder or You | Run `REPORTING_SMOKE_SECRET='…' node tools/reporting-smoke.mjs https://<preview>/api/reporting/inbound-email --sender <approved address> --subject "Comp Report smoke test"` (the secret is typed in your own terminal, never shared). | Eight lines, every one `PASS`. A `NOTE` line says which setting is wrong if not. |
| 8 | **Try it with five invented reports** | You | The Builder generates five made-up files (`SYNTHETIC_OUT=<folder> npx vitest run src/lib/reporting/make-synthetic.test.ts`). Email them, one per mail, from an approved address with the report's name in the subject, through the normal forward. | Resend shows the Hub's delivery answered 200 `processed`. The made-up salons appear as "not in mapping". The Reporting tab is still hidden. |
| 9 | **Let it run quietly (2 to 4 weeks)** | You + Reviewer | Point the production webhook at the Hub. Leave `REPORTING_SHOW` unset. Each week compare counts with Ask Sunny (counts and checksums only). | Nothing visible in the Hub; Resend shows 200s. |
| 10 | **Switch it on** | You | In Vercel, Production: add `REPORTING_SHOW` = `on`, redeploy. Sign in as an administrator. | A **Reporting** tab before Financials; real Revenue and Tans on Home with an "as of" line. |

## Two decisions still open on your side (a short answer each is enough)

- **D8: what feeds Financials' costs and budget.** The three reports hold revenue and tan counts only: no costs, no budget. Financials (and Home's EBITDA, COGS and Labor cards) therefore stay sample figures, clearly labelled. Decide where real costs and budget will come from (for example an accounting export or a budget file), and whether those three Home cards stay visible as "Sample figures" or are hidden until then.
- **D10: who owns the salon list.** Name the person who adds or corrects salons in the list, and how often they look at the "Salons not shown" list (for example weekly, the day after the first Sales Totals of the month). Without an owner, a salon missing from the list simply stays missing.

Also still to come from you: approval of the three database changes (the Reviewer will ask), the Resend test (step 1), and the Vercel values (step 6).

## How your existing setup is reused (no new Outlook rule)

Your Outlook rule already forwards the report emails to **one** Resend receiving address, and a Resend webhook (event `email.received` only) delivers
each one to Ask Sunny. The same address and the same rule carry Comp Report, Sales Totals and Spa. So for the Hub you only **add a second Resend
webhook for that same address** (step 1), pointing at the Hub. Nothing changes in Outlook and nothing changes for Ask Sunny. "Forward to a second
address" is only a fallback if Resend turns out not to notify two webhooks. (The receiving address is deliberately not written in these documents:
anyone who knew it and an approved sender's address could forge an email.)

## Who may send (decided and entered)

The Hub accepts mail only from the exact sender addresses it is given, with no wildcards. From Ask Sunny's own record of real deliveries, two people
send these reports: one address at **suntancity.com** (the Comp Report, about weekly, and the Sales Totals, about daily) and one at **glowbrands.com**
(some Comp Reports, some Sales Totals, and the Spa reports). **Note the domain: it is suntancity.com for the main sender, not glowbrands.com.**
The Comp Report and Sales Totals lists in the Hub's Vercel settings were entered by the Reviewer as exactly those two addresses; the Spa list is Ask
Sunny's own. The addresses themselves are in Vercel only, not in these documents.

## The facts the Builder still needs from you (not secrets)

1. **The subject wording of the three emails** if it is not "Comp Report ...", "Sales Totals for ..." and "Spa Sessions per Unique Tanner ..." (the Hub routes on those words; Ask Sunny's routing for the same reports uses them too).
2. **Whether Resend notifies two webhooks for one address** (step 1). That is the only open technical question left about forwarding.

## What you enter yourself in Vercel (names only; you type the values, nobody else sees them)

| Name | Where the value comes from |
|---|---|
| `REPORTING_RESEND_WEBHOOK_SECRET` | The signing secret Resend showed in step 1 (a different one for Preview and Production). |
| `REPORTING_RESEND_API_KEY` | A new Resend API key you create just for the Hub (so it can be switched off alone). **It must be a "Full access" key.** The route makes exactly one call with it: list the attachments of a received email (`GET /emails/receiving/<email id>/attachments`); the file itself is then downloaded from the signed address that call returns, without the key. Resend documents only two key types, "Full access" and "Sending access" ("can only send emails"), and does not state which one may read received mail; by its definitions only Full access can, so plan on Full access (not verified by a live call). Full access can also change things in Resend, so: make it only for the Hub, never reuse Ask Sunny's key, keep it Sensitive in Vercel, and revoke it if the Hub is ever switched off for good. |
| `REPORTING_INGEST_DB_URL` | The `reporting_ingest` connection string from step 5. |
| `REPORTING_FAMILIES_ENABLED` | Type `comp_report,sales_totals,spa_engagement`. |
| `REPORTING_APPROVED_SENDERS` | **Done by the Reviewer** (the two exact sender addresses above). |
| `REPORTING_SALES_TOTALS_SENDERS` | **Done by the Reviewer** (the same two addresses). |
| `REPORTING_SPA_ENGAGEMENT_SENDERS` | **Done by the Reviewer** (Ask Sunny's own spa list). |
| `REPORTING_SHOW` | Leave empty until step 10. |

Optional, only if something asks for it: `REPORTING_EXPECTED_RECIPIENT` (the fallback address), `REPORTING_ATTACHMENT_HOSTS` (once the real
download host is seen in a delivery), `REPORTING_INGEST_DB_CA` (only if the first smoke test says the database certificate is not trusted).

**If a report is renamed** (its email subject changes): add the new words to `REPORTING_COMP_REPORT_SUBJECTS`, `REPORTING_SALES_TOTALS_SUBJECTS` or
`REPORTING_SPA_ENGAGEMENT_SUBJECTS` in Vercel (comma-separated, 3 to 80 characters each, case and spacing ignored), then redeploy. They are added to the built-in
words, never replace them, so the old name keeps working. A malformed list makes the route answer "not configured" until it is fixed.

The sender addresses are copied by you from Ask Sunny's settings into the Hub's settings. Do not paste them into chat or documents.

The rules an automation must follow (sender, subject words, one attachment, repeats and corrections) are in `docs/reporting-inbound-contract.md`.

## If you want it off again

Remove `REPORTING_SHOW` (or set it to `off`) and redeploy: the tab and the Home figures disappear at once. To stop reading email altogether, switch
off the Hub's webhook in Resend. Nothing is deleted either way, and Ask Sunny is never affected.

## What you will notice

- **"Salons not shown: N (not in mapping)"** lists salons in a report that are not in the salon list yet. Add them and re-send; nothing is guessed.
- If a report's layout changes, the tab says the latest report was refused and keeps showing the previous one.
- The full "what can go wrong and what you will see" table is at the end of `docs/reporting-go-live.md` (the technical checklist behind this page).

## Trying it on a Preview deployment: what must exist, and what differs

- **Variables needed in Vercel's Preview scope** (each with its own Preview value): `REPORTING_RESEND_WEBHOOK_SECRET`, `REPORTING_RESEND_API_KEY`, `REPORTING_INGEST_DB_URL`, `REPORTING_FAMILIES_ENABLED` and the three `REPORTING_*_SENDERS` lists. The Hub's own existing variables (Supabase address and publishable key, `SALON_DATA_SOURCE`, and so on) are needed for the page and the sign-in as for any Preview. Leave `REPORTING_SHOW` unset on Production until step 10; set it to `on` only on the Preview you want to look at.
- **Code that behaves differently on Preview or Production:** only one thing, and only if you ask for it. The synthetic example data mode (`REPORTING_DATA_SOURCE=fixture`, used for layout checks) is refused when `VERCEL_ENV` is `production`. Nothing else in the route or the pages looks at `VERCEL_ENV`; the settings alone decide.
- **Watch out: there is one database.** The database changes were applied to the real project, so a Preview that uses the real `reporting_ingest` connection string writes into the real database. For the made-up test (step 8) the files carry invented dates in August and September 2026 and invented salons, so they cannot replace real figures; the made-up rows must still be removed afterwards by reviewed SQL (find them by the test sender address and those dates). If you would rather keep the real database untouched, test on a Supabase branch instead and give the Preview that branch's connection string.
- **Vercel's login screen on Previews:** a Preview may sit behind Vercel's own sign-in, which would block Resend's webhook. Use Vercel's "Protection Bypass for Automation" for the test (Resend cannot add a header; Vercel documents the bypass as also accepted in the address's query string: check that on the day), or switch protection off for that one deployment.

