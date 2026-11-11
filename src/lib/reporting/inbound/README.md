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

Hardening (attacker's view): the attachment address comes from Resend's API and is treated as untrusted (`safe-download.ts`): https only, no
credentials or port in the URL, a real host name, optional strict allow-list `REPORTING_ATTACHMENT_HOSTS`; the address the name resolves to is
checked inside the socket's own lookup (loopback, private, link-local incl. 169.254.169.254, CGNAT, multicast, documentation, unique-local,
IPv4-mapped/6to4/NAT64 forms are refused, so a DNS answer cannot change between check and use); redirects only to https on the same host, at most 2;
the body is streamed with a byte cap and a time cap and the connection is destroyed on excess. The webhook body is read with a cap (never fully
buffered), the Resend list answer is capped at 1 MB, the file type is decided from bytes only, the file name is used for a type check and nothing
else, and the database connection is one short-lived connection per request, closed in a finally, with TLS always verified and timeouts set.
`tools/reporting-smoke.mjs` and `docs/reporting-go-live.md` describe the synthetic end-to-end test.

Known limits: the time budget cannot interrupt CPU-bound work inside ExcelJS (the platform `maxDuration` of 60 s is the hard
stop); ExcelJS loads a whole sheet, so memory is bounded by the byte caps above, not by a row count; a parse failure is
answered but not recorded in the database (nothing is parsed to record); the svix-id is stored but not enforced as unique.
