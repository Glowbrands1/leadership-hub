# The inbound route's contract (for anyone building an automation around it)

`POST /api/reporting/inbound-email` is Resend's `email.received` webhook for the Hub. Any automation that feeds it (or that sends or forwards
the report emails) must keep to this; the route itself is stable and will not change without this page changing.

## What an email must look like

| Rule | Detail |
|---|---|
| Signed by Resend | Svix signature over the raw body, 5 minute window. Nothing else is accepted (answers 401). |
| Event | Only `email.received`; every other event is acknowledged and ignored (200). |
| Sender | The `From` address must be **exactly** one on the family's list (no wildcards, no domains). Today: the two people who send Ask Sunny's Comp and Sales reports. |
| Subject words | Comp Report: contains `comp report`. Sales Totals: contains `sales totals`. Spa: `spa sessions per unique tanner` or `wellness sessions per unique tanner`. Case and spacing do not matter. Each family can have extra fragments added with `REPORTING_COMP_REPORT_SUBJECTS`, `REPORTING_SALES_TOTALS_SUBJECTS` or `REPORTING_SPA_ENGAGEMENT_SUBJECTS` (comma-separated, 3 to 80 characters, no control characters); they are added to the words above, never replace them, and an invalid list makes the route answer 503 `not_configured`. Sender approval stays per family. Mail that matches no family is ignored (200). |
| One attachment | Exactly **one** eligible attachment per email. Zero or more than one eligible is ignored (`no_attachment`, `ambiguous_attachments`). Images, PDFs and inline parts do not count. |
| File type | Comp and Spa: a real `.xlsx`. Sales Totals: the HTML report saved as `.xls`. The type is decided from the bytes, not the name. Macro workbooks (`.xlsm`, `.xlsb`) are refused. Maximum 20 MB. |
| Sheets (Comp) | One workbook, three sheets (`CompReport(MTD) vs 2024`, `CompReport(MTD)`, `CompReport(YTD)`). Each sheet found is its own ingestion; a sheet that is not in the file is skipped. |
| Salons | Only salons in the Hub's salon map are kept. The others are rejected and listed ("Salons not shown"), never guessed. |

## What the Hub answers (so an automation can read the outcome)

`200 {status: "processed", results: [...]}` with a status per sheet; `200 ignored` with a reason word (nothing stored); `200 failed` with a stage and
code (the file is refused: layout changed, archive guard); `503 retry` (Resend or the database unavailable: Resend retries on its own over roughly a day: after 5 s, 5 min, 30 min, 2 h, 5 h, then twice 10 h);
`503 not_configured`; `401`. Nothing in an answer contains data from the file.

## Repeats, corrections, cadence

- **The same file again** (same bytes, for example a re-forward or a Resend retry): recognised by its SHA-256 hash, `already_ingested`, nothing changes.
- **A corrected file for the same report date (and sheet):** a different hash, so it is ingested and the earlier figures for that date and sheet are
  **superseded** (marked, never deleted). A different date supersedes nothing.
- **The same email (Message-ID) with a different file:** refused as `duplicate_message`; send the correction as a new email.
- **Sales Totals about daily:** every report date is its own snapshot (previous day and month to date). **Comp about weekly:** every period end is its own set.
  Neither is ever summed across dates. One successful ingest per file and parser version.
- **A backfilled date** (Ask Sunny's history copied once) is superseded by a real email for the same date and sheet.
- A report that arrives while the Hub is down is retried by Resend; after that it can be replayed from the Resend dashboard.

Details: `docs/reporting-go-live.md` (what can go wrong), `src/lib/reporting/inbound/README.md` (the route).
