# Vendored from Ask Sunny (pinned copy)

| | |
|---|---|
| Source | https://github.com/Glowbrands1/ask-sunny (public repository, read as data; nothing in it was executed) |
| Pinned commit | `9879bcd1b87f301a9354a4fddf9db566458e9a07` (commit date 2026-11-02 04:26:43 +0800) |
| Copied on | 2026-11-01 |
| Source folder | `src/lib/reporting/` |
| Local patches | **None.** Every file is byte-for-byte the source file. `VENDORED.sha256` records each file's hash; a test fails if one changes. |
| Why vendored (D6) | Hub keeps its own database and shares no runtime code with Sunny; a pinned copy is visible and reviewable. |

## What is here (pure parsing only)

`workbook.ts` `cells.ts` `period.ts` `types.ts` `errors.ts` `parser.ts` `salon-number.ts` `store-identity.ts` `html-report.ts` `ppta.ts`
`validation.ts`, `comp-sales/*` (MTD, rolling and YTD parsers, metric catalogue), `sales-totals/{parser,metric-map}.ts`,
`spa-engagement/{parser,metric-map}.ts`.

Deliberately NOT copied: everything with `server-only`, Supabase or repository code (`intake*.ts`, `ingest*.ts`, `repository/*`,
`read/*`, `scope/*`, `inbound/*`), the AI/briefing code, Sunny's tests and fixtures (the hub writes its own synthetic ones in
`../../__fixtures__`), and the Bed Usage and Spa Wellness parsers (D2: those families stay off).

Note on company scope: `store-identity.ts` names one company (`AUTHORIZED_COMPANY`, "JB and Associates"), which is the vendored Spa
parser's DEFAULT scope. The hub takes salons from EVERY company (decision from Paulyne), so it does not rely on that default and no
vendored file is patched: `src/lib/reporting/parsers.ts` reads the Roster's company column and calls the vendored parser once per
company through its own `company` option, then merges the salons. Comp Report and Sales Totals never filtered by company. What is
kept is decided only by `reporting.salon_map` (exact match; an unmapped salon of any company is rejected and listed by name).
The source's district and region fields hold a manager's personal name; the hub's database does not store them (D7).

## Detecting drift

1. **Local edits:** `npx vitest run src/lib/reporting/vendored-integrity.test.ts` compares every file with `VENDORED.sha256`.
2. **Upstream changes:** with a read-only checkout of Ask Sunny anywhere on disk,
   `tools/check-sunny-drift.sh /path/to/ask-sunny` lists which vendored files differ from that checkout (and the checkout's commit).
   Run it quarterly and whenever Sunny changes a parser. A difference is a decision: re-vendor under a new folder name
   `sunny@<new sha>` (update the imports, this file and the manifest), or record why not.
3. **Vocabulary:** `contract.test.ts` extracts the metric list from the reporting migration and compares it with every code
   the vendored parsers can emit, so a new Sunny metric fails a test instead of failing in production.
4. **Template changes at the source:** the parsers classify `template_drift` versus `unsupported`; the webhook route (step 3)
   records and surfaces them.
