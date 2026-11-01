# Inbound report route (`POST /api/reporting/inbound-email`)

Resend's `email.received` webhook for the hub. Reachable without a session (the only `/api` path other than the salon
upload function that the proxy does not gate); protected by its Svix signature, checked first. Nothing is logged.

Order: settings (fail closed, 503) -> body size (413) -> Svix signature over the raw body (401) -> JSON shape (400) ->
event type -> recipient (optional), subject and exact-sender gates -> attachment metadata (macro and size refused) ->
download with a streaming cap -> bytes checked (zip guard for `.xlsx`, HTML check for Sales Totals) -> parse (time budget)
-> `reporting.ingest_report` as the limited `reporting_ingest` role -> answer in fixed words and counts.
Ignored or refused mail answers 200 (so Resend does not retry forever); a Resend or database outage answers 503 (retry).

Go-live checklist, order and roll-back: [docs/reporting-go-live.md](../../../../docs/reporting-go-live.md).

Settings (names only, values in Vercel, Sensitive, different per environment): `REPORTING_RESEND_WEBHOOK_SECRET`,
`REPORTING_RESEND_API_KEY`, `REPORTING_INGEST_DB_URL` (needs `sslmode=require`), `REPORTING_FAMILIES_ENABLED`,
`REPORTING_APPROVED_SENDERS`, `REPORTING_SALES_TOTALS_SENDERS`, `REPORTING_SPA_ENGAGEMENT_SENDERS`, optional
`REPORTING_EXPECTED_RECIPIENT`. Any required one missing or malformed, or an unknown family listed: the whole route refuses.

Limits (`limits.ts`): webhook body 256 KB; attachment 20 MB; zip entries 500, entry 64 MB, total 160 MB, ratio 100 over 1 MB,
40 worksheets; parse budget 40 s; timestamp tolerance 5 min. The zip guard reads the central directory first and then inflates
each entry with a cap equal to its declared size, so an archive that lies about its size is refused before ExcelJS sees it.

Company scope: salons of every company are accepted if they are in `reporting.salon_map` (which carries `company`); an unmapped
salon of any company is rejected and listed by name. The hub currently knows only the 15 JB and Associates salons (Salon Details), so
every other company's salons will show as "not in mapping" until Paulyne supplies the map rows.

Known limits: the time budget cannot interrupt CPU-bound work inside ExcelJS (the platform `maxDuration` of 60 s is the hard
stop); ExcelJS loads a whole sheet, so memory is bounded by the byte caps above, not by a row count; a parse failure is
answered but not recorded in the database (nothing is parsed to record); the svix-id is stored but not enforced as unique.
