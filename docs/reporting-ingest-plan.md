# Plan: one forwarded report email updates both Ask Sunny and the Leadership Hub

Status: **DESIGN ONLY.** No application code, no migration, nothing applied or deployed.
Branch `claude/hub-reporting-plan`, from `main` 10a6653 (= production). Written 2026-11-01.

Evidence base: a read-only shallow clone of the public `Glowbrands1/ask-sunny` repo (its files were
read as data and nothing in it was run); the hub repo; Next.js docs in `node_modules/next/dist/docs`;
and Resend's public documentation. Ask Sunny's database was never queried. No secret value was read.

---

# PART 1. Plain language (for Paulyne)

**What you asked for.** When Elliot's report emails arrive and get forwarded, you want the Leadership
Hub to pick up the same numbers Ask Sunny already picks up, and show them in the Hub.

**The recommended way (Option A).** The email is forwarded once. Resend (the mail-catching service
Sunny already uses) tells *two* separate listeners about it: Sunny's, which already exists, and a
new Hub one. Each reads the attached spreadsheet on its own and saves the numbers in its own
database. Sunny is not touched, and if one app is down the other still works.

**What I could not confirm.** Resend's public pages do not say, in words, that one inbound address
can notify two listeners. They describe creating a webhook (a listener) with its own secret, and show a
list with two of them, but only for different event types. So **Step 0 is a 10-minute test you do in
the Resend dashboard** (section 7). If it fails, the backup is that the Outlook rule forwards to two
addresses. Either way the answer is cheap to find out; nothing needs to be guessed.

**Two safety rules that shape everything.**
1. The Hub has deliberately no master database key. The new listener cannot use one. Instead it gets
   its own tiny database login that can do exactly one thing: hand a checked, already-parsed report
   to one database function. It cannot read reports, change who has access, or touch Salon Details,
   Meetings or L10 (section 4).
2. A salon whose number is not on the Hub's mapping list is **rejected and listed for a person to fix**.
   It is never matched by guessing on the name (section 3).

**What you would see in the Hub** (every number Sunny has, for you to tick, is in section 6):
- A new **Reporting** tab: Comp Report, Sales Totals, Spa (Engagement, later Wellness), Bed Usage when switched on.
- Home: real Revenue and Tans cards and locations table figures from Sales Totals, replacing mock numbers.
- **Financials** stays its own tab, as Maddie asks. These reports cannot fill the P&L, budget variance
  or COGS targets (they contain revenue and tan counts, no costs and no budget). Details in 6.3.

**What I need from you**, in order, is in section 7. The short version: one Resend click-test, one
Outlook rule check, five Hub settings (names in section 7), one reviewed Supabase migration, and
the list of salons with their Sunny numbers. **Decisions needed** are in section 10.

**Effort:** about 20 working days of build and testing, plus 2 to 4 weeks of shadow-running
(watching, with nothing shown). Section 9.

---

# PART 2. Technical detail

## 1. How Ask Sunny does it today (10 lines)

1. Elliot emails the report; an **Outlook rule** forwards a copy to a Resend inbound address.
2. Resend accepts mail on a verified receiving domain, parses it, and POSTs an `email.received`
   event to Sunny's webhook (`/api/reporting/inbound-email`). The event carries metadata only
   (from, subject, message_id, attachment names and sizes), never the file.
3. **Signature first**: Svix/Standard-Webhooks HMAC-SHA256 over the raw body (`svix-id`, `svix-timestamp`,
   `svix-signature`), 5-minute timestamp tolerance, constant-time compare. Unsigned = 401.
4. Only `email.received` is handled; other events are acknowledged and dropped.
5. **Sender gate**: exact address match against a per-family env allowlist (no domain wildcards). Unset = nobody admitted.
6. **Subject gate**: per-family substring (`comp report`, `sales totals`, spa/bed fragments). Rejections still return 200 so Resend does not retry forever.
7. Sunny calls Resend's API (`RESEND_API_KEY`) to list attachments and download the file (50 MB cap, `.xlsx` only,
   except Sales Totals, which is HTML saved as `.xls`); the file type is confirmed from its bytes.
8. **Parsers** run on the workbook structure (not filename): Comp Report (3 sheets), Sales Totals, Spa Engagement; Bed Usage and Spa Wellness exist but have no sender configured.
9. **Idempotent facts**: SHA-256 of the file (layer 1) and email Message-ID (layer 2); one success per (file, parser, version);
   a corrected file for the same period/date *supersedes* old rows (marked, never deleted); each parser is its own transaction; failures are recorded.
10. Facts land in `comp_sales_facts`, `sales_totals_facts`, `spa_engagement_*` etc.; the dashboard and the assistant read them
    server-side. Nothing is logged: no payload, filename or figure.

## 2. Architecture options

**Option A (recommended): the email feeds both apps independently.**
A second Resend webhook endpoint in the Hub (`POST /api/reporting/inbound-email`, a *new* route in the hub)
with the hub's own signing secret, own sender/subject gates, own parsers and own database.

**Is one inbound address allowed to notify two webhook endpoints? Not confirmed by the docs.** What the docs say
(quoted from resend.com, 2026-11-01):
- Create-webhook API: "Create a webhook to receive real-time notifications about email events." with parameters
  `endpoint` ("The URL where webhook events will be sent.") and `events` ("Array of event types to subscribe to."). It states no limit on the number of webhooks, and does not say whether several may subscribe to the same event. Each creation response carries its own `id` and `signing_secret`.
- Receiving: "Resend processes all incoming emails to your receiving domain, parses the contents and attachments" and sends a POST "to an endpoint that you choose". "Any email sent to any username at your receiving domain will be received by Resend and forwarded to your webhook."
- The webhooks pages state nothing about fan-out to multiple endpoints, and the retry schedule page lists: immediately, 5 s, 5 min, 30 min, 2 h, 5 h, 10 h, 10 h.
- The email.received payload `data` holds `email_id, created_at, from, to, bcc, cc, received_for, message_id, subject, attachments`; "Webhooks do not include the email body, headers, or attachments, only their metadata."

So: **Step 0 (Paulyne) is an empirical test**: add a second webhook for `email.received` pointing at a throwaway endpoint (or the hub preview once built), send one test mail, confirm both endpoints get a delivery. The webhook-fan-out is *very likely* to work (it is the normal webhook model) but it is **unverified**.

**Fallback A2 (if fan-out does not work or the tester is unsure):** the Outlook rule forwards to **two** addresses on the receiving domain (for example `reports@...` for Sunny and `hub-reports@...` for the hub). Because Resend forwards *every* address at the domain to the webhooks, each app must then also check `received_for`/`to` and ignore mail not addressed to it. The hub gate therefore includes an expected recipient value. (That Outlook can add two forward targets in one rule is standard but must be confirmed in Paulyne's Outlook.)

| | A: both listen (recommended) | B: hub reads Sunny's finished numbers | C: two-way sync |
|---|---|---|---|
| One forwarded email updates both | yes | yes (Sunny first) | yes |
| Coupling | none; separate DBs and secrets | hub depends on Sunny's availability, schema and a credential into Sunny's DB | tight, both ways |
| New access into Sunny | none | needs a read-only API or DB role on Sunny: **new door into data that today is server-only by design** (Sunny revoked all browser access to reporting tables) | needs write paths both ways |
| Changes to Sunny | none | yes: new endpoint to build, secure, scope | yes |
| Hub keeps own history | yes | only what Sunny exposes | conflicts |
| Failure mode | one app misses a mail: replay in Resend | Sunny outage or schema change blanks the hub | divergence: which copy is right after a correction? |
| Cost | parsers + ingest (this plan) | smaller code, larger ongoing risk | highest |

Why not C: two sources of truth that can both write guarantee conflicting corrections (a re-sent corrected file would supersede in one app first and echo back), loops, and a security surface in both directions. Nothing in the goal needs it.
Why not B (as the main path): smallest build, but it turns Sunny's server-only data into a service and makes the hub's numbers depend on Sunny's release cycle. Reasonable as a *temporary* bridge only if the second webhook is impossible and Paulyne accepts a Sunny change; not recommended.

## 3. Hub data model

New schema `reporting` in the hub's Supabase project, following the hub's existing pattern (`app`, `salon`, `l10` schemas; `app.has_role`). Minimal tables (names indicative):

| Table | Purpose | Notes |
|---|---|---|
| `reporting.sources` | one row per report family (comp_report, sales_totals, spa_engagement, bed_usage, spa_wellness) with `enabled` | gates shadow/show per family |
| `reporting.files` | one row per received file: sha256 (unique), message-id, sender, received_at, size, family | **bytes are not stored in v1** (see below) |
| `reporting.ingestions` | one row per parse attempt: parser key + version, status, period/date, counts, warnings, failure reason | partial unique index: one success per (file, parser, version) |
| `reporting.periods` | reporting calendar: grain (mtd/ytd), period_end | unique (grain, period_end) |
| `reporting.salon_map` | **the mapping**: `sunny_salon_number` (text, zero-padded) → hub `salon_code` (from `salon.salons.code`) + location id/region, status, reviewed_by/at | see below |
| `reporting.metrics` | controlled vocabulary (code, label, unit, aggregation) | a parser cannot invent a metric |
| `reporting.comp_facts`, `reporting.sales_facts`, `reporting.spa_facts` (+ `bed_facts` later) | the numbers, with `superseded_by_ingestion_id` | mirrors Sunny's live-key pattern |
| `reporting.rejected_rows` | unmapped salons / bad rows awaiting a person | names + counts only, no figures |

Optional: store the raw file in a private Storage bucket for re-parse and audit. Recommended **off in v1** (decision D5): salon financials in a second place is a bigger risk than re-requesting from Resend, and the hash plus Resend's own copy suffices for audit.

**How hub locations map to Sunny's salon numbers.** They do not line up today, so a map is mandatory:
- Hub identities: mock locations use slugs (`omaha-west`); the real Salon Details data keys salons by `salon.salons.code` (e.g. `KS-SRG`, `MO-SSQ`; letters, not numbers).
- Sunny identities: zero-padded text `salon_number` (e.g. `0468`) in the Comp Report; **Sales Totals and the spa/bed reports carry only store *names*** (Sunny resolves Sales Totals by exact `store_name`, and spa/bed names via the Roster sheet of the Spa Engagement workbook, which is the only place a number appears).
- `reporting.salon_map` is keyed on the Sunny number. For name-only reports the table also holds the exact source `store_name` aliases (a second table `reporting.salon_aliases(store_name → sunny_salon_number)`), populated from the Comp Report and the Roster, never from fuzzy matching.
- **Who maintains it:** `hub_admin` through an admin screen or reviewed SQL; seeded once from a list Paulyne supplies (salon code, Sunny number, exact names). The ingest function can read it but **cannot write it**.
- **Unmapped salon: rejected, not guessed.** The row is dropped, recorded in `rejected_rows` (name/number, report, date, count), the delivery's ingestion is marked `succeeded_with_rejections`, and the Reporting tab shows a banner "N salons not shown: not in the mapping". No fuzzy, prefix or edit-distance matching. (Sunny's own rule; its comment: `KS Lawrence` and `KS Lawrenceburg` are two real salons.) A delivery that resolves **zero** salons fails instead of writing an empty period.
- Sunny also scopes to one company (JB and Associates); the hub inherits the same effect because only mapped salons are kept. Chain/peer benchmarks are stored as bare averages and counts, no other-company names.

**Row-level security** (hub style: RLS enabled **and forced**, no grants to `anon`):
- Reads through `SECURITY DEFINER` read functions or `SECURITY INVOKER` views gated by `app.has_role(...)`.
- New roles (added to `app.roles`): `reporting_viewer` (all mapped salons) and `reporting_financial_viewer` (Sales/Comp dollars). `hub_admin` implies both, as today. A region-scoped viewer is possible later through `salon_map.region`; v1 decision D4.
- `anon`: nothing. `authenticated`: select only through the gated functions. Writes: only the ingest function (section 4).

**History and idempotency** (same layers as Sunny, so behaviour matches):
1. Same file twice: unique `sha256` and message-id; `begin` returns `already_ingested`, nothing changes.
2. Same parser version twice on same bytes: partial unique index on success.
3. **Corrected file for the same period/date supersedes:** old rows get `superseded_by_ingestion_id`; nothing deleted; live-key unique indexes keep exactly one live row per salon/period/metric/basis year (and sheet, for Comp).
4. A different date or period supersedes nothing; MTD values are never summed across dates; daily and MTD are separate windows.
5. Parser upgrade: re-parse needs the file again (or stored bytes), so a new version never rewrites history silently.

## 4. The write path with no signed-in person

**Constraint:** the hub has no service key anywhere on purpose (hub reads run as the signed-in person; salon functions grant to `authenticated`). A webhook has no person. The narrowest proposal:

**Dedicated database role `reporting_ingest`** (a login role, not `service_role`):
- It owns nothing, has **no table privileges at all**, and `EXECUTE` on exactly one function: `reporting.ingest_report(jsonb)`.
- The function is `SECURITY DEFINER`, `set search_path = ''`, and does everything inside one transaction: validates the payload shape and size, checks family `enabled`, resolves salons **only through `salon_map`**, writes begin/complete/supersede, returns counts and the list of unmapped salon names.
- It writes only to the `reporting` schema. It cannot read any fact, cannot write `salon_map`, `app.user_roles`, `salon.*`, `l10.*`, or storage.
- The role has `statement_timeout`, `lock_timeout` and a low connection limit.

**How the route connects.** Two ways exist; the plan prefers the first and flags the second as a decision (D3):
1. *Postgres JWT:* mint a short-lived JWT for the role `reporting_ingest` inside the route and call PostgREST RPC with it. Requires the JWT signing secret, which is effectively a master credential, so **rejected**.
2. *Database login for `reporting_ingest`* using a direct or pooled Postgres connection string (Supabase supports custom roles with their own password), used only by this route via a small Postgres client. Only that role's password is exposed to Vercel. If the hub's Supabase project must keep PostgREST-only access, the fallback is an **Edge Function** holding the secret, verifying a request-level HMAC, and calling the same function, with the hub route holding only an HMAC key (more moving parts; decide in D3).

**Secret storage.** Names only (values never in the repo, chat or logs): the role password / connection string and the Resend signing secret live as **Vercel environment variables, Production and Preview scopes marked Sensitive**, separate values per environment, rotated per section 7. The Resend webhook signing secret supports rotation (several `v1,` signatures are accepted during a window).

**Route ordering (security model), copied from Sunny and kept:** raw body via `request.text()` first (Next docs show this exact webhook pattern); verify signature; check event type; sender/subject gates; recipient check (A2); only then call Resend for the attachment; confirm file type from bytes; size cap; parse; call `ingest_report`.

**Hub-specific implementation traps found in the docs/code:**
- `src/proxy.ts` gates *every* path except an explicit list (`api/salon_parse$`). The new route must be added to that exclusion, or Resend's POST is redirected to `/login`. It is then protected only by its own signature, so this is a reviewed change with a test that other `/api` paths stay gated.
- The hub sets `cacheComponents: true`. Next 16 removed `export const dynamic` (and `revalidate`/`fetchCache`) under Cache Components (route-segment-config version history), so Sunny's `export const dynamic = "force-dynamic"` must **not** be copied verbatim. A POST handler reading the request is already dynamic; verify in a preview build. `export const maxDuration` and `runtime = "nodejs"` remain documented.
- The hub has `app/api` Python function `salon_parse` and a `vercel.json`; the webhook is a Node route and needs its own `maxDuration` (Sunny uses 300; a Vercel plan limit applies, check the project's plan).

**Threat table**

| Threat | Mitigation | Residual |
|---|---|---|
| Forged webhook | Svix HMAC over raw body, constant-time compare, secret per environment, 401 uniform | secret leak = rotate |
| Replay | 5-min timestamp tolerance + `svix-id` stored and rejected if seen + file SHA-256 idempotency | none for same bytes |
| Malicious attachment | accept only `.xlsx` (zip magic bytes) or the known HTML-as-`.xls`; parse in the route only after type and size checks; no macros executed (parsers read cell values); zip-bomb guard: cap uncompressed size/entry count | parser library bugs: pin and update |
| Oversized file | attachment `size` pre-check, download cap (Sunny: 50 MB), streaming abort, function memory/time limit | cost spike bounded |
| Formula / macro content | read cached values only, never evaluate; `.xlsm`/`vbaProject.bin` rejected; strings stored as text and rendered as text (no HTML injection); CSV-style leading `=+-@` neutralised if ever exported | none known |
| Sender spoofing | `From` is forgeable: it is a filter only. Real proof = signature (message came through our Resend). Optional: require Resend/SPF/DKIM results if the payload exposes them (not documented: verify). The hub additionally validates **content structure** (identity markers) | an internal sender with Outlook access could still send a doctored real-looking file: same trust as Sunny |
| Flooding | uniform 200 for ignored mail, cheap checks before download, per-family rate counters in `ingestions`, Vercel firewall rate-limit on the route, Resend retries bounded by its schedule | cost bounded |
| Prompt-injection-like text in cells | cells are data: never passed to an LLM by the ingest; any future assistant reading hub facts treats strings as untrusted; salon/store names validated against the map and discarded if unmapped; metric labels come from the controlled vocabulary, not the file | the hub's Ask panel must not be fed raw cell text |
| Data leaving through logs | nothing logged (no payload, filename, figure); responses carry counts, codes, family only; errors use fixed `stage` identifiers; no `console.log` of bodies; Vercel log drains reviewed | platform request logs show URL/status only |
| Mapping table abuse | ingest role cannot write it | n/a |
| Overbroad role | `reporting_ingest` has one EXECUTE and no table rights; verified by a catalog query in the review checklist | n/a |

## 5. Parsers: vendor or share?

Sunny's parsers (about 13,700 lines including tests; ExcelJS-based; pure functions "bytes to ParsedReport", no DB or network inside `workbook.ts`, `cells.ts`, `period.ts`, family `parser.ts`/`metric-map.ts`) are the valuable, hard-won part: header-nearest-data rules, seven mis-headed columns proven from data, `n/a` handling, Sales Totals HTML-under-`.xls`, `RANK.EQ` reproduction.

| | Pinned vendored copy (recommended for v1) | Shared package |
|---|---|---|
| Speed | fastest | needs a package repo, publishing (private npm/GitHub Packages), CI in two repos |
| Drift | real, but visible: copy records source commit SHA; a script diffs against Sunny's tag | single source, but both apps' releases couple |
| Isolation | hub keeps "shares no code with Sunny" (README statement) | breaks that statement; needs README update |
| Risk | forgetting to port a Sunny fix | breaking change hits both apps at once |

**Recommendation:** vendor `workbook, cells, period, types, errors, comp-sales/*, sales-totals/*, spa-engagement/*` (and bed-usage/spa-wellness, switched off) into `src/lib/reporting/vendor/sunny@<sha>/`, **excluding** everything with `server-only` DB repositories, Supabase clients, `ingest.ts`/`intake.ts` write paths, `scope/*` and AI/briefing code. Add a `VENDORED.md` (source URL, commit SHA, date, list of local patches, which should be none). Move to a shared package later only if both teams want it (decision D6).
**Licence/ownership:** both repos are Glowbrands1 company code; the Sunny repo is public but I found no separate licence needed for internal reuse. Paulyne/owner should confirm no third-party notices apply (ExcelJS is MIT; dependency licences carry over). Not legal advice.
**Detecting Sunny template change:** (1) parsers already classify `template_drift` vs `unsupported`; the hub records and surfaces it; (2) a drift alert: any delivery rejected as drift emails/flags a person; (3) a **fingerprint** of each sheet's header band stored per ingestion; a change in fingerprint with otherwise-successful parse raises a "template changed" warning; (4) the shadow-mode comparison with Sunny (section 8) catches silent differences; (5) a quarterly diff of the vendored copy against Sunny's `main`.

## 6. What the hub would show

### 6.1 Every number Sunny already has, per report (tick the ones you want)

Format: [ ] metric. "Per salon" unless noted. Percent values are stored as fractions.

**Comp Report** (comparable-store; descriptors A to T; period = MTD date; also YTD and rolling sheets). Sunny seeds 8 base measures, each with a current-year value, a baseline-year value and a % change (16 metric codes), plus rolling windows for revenue and tans:
- [ ] OTC Revenue (current / baseline year / % change)
- [ ] EFT Revenue (same three)
- [ ] Total Revenue (same three)
- [ ] UV Tans
- [ ] Sunless Tans
- [ ] Spa Sessions
- [ ] Unique Tanners
- [ ] Total Tans
- [ ] YTD versions of the above (separate sheet/period grain `ytd`)
- [ ] Rolling last-N-months Total Revenue and Total Tans, current vs prior year, % change
- [ ] Descriptors, per period: district, region, company/ownership, DMA, pricing plan, comp-salon flag, spa pieces + install date, quintile group, revenue rank, salon age, avg client age, market consolidation, nearest competitor distance (manager names are descriptive only; recommend **not** shown in v1)
- Not available by design: company totals, targets, period-over-period beyond what the sheet holds.

**Sales Totals** (daily snapshot; each report date is its own snapshot; daily and MTD windows):
- [ ] Grand Total (sales)
- [ ] PPTA (per tan average)
- [ ] Tans
- [ ] EFTs (memberships)
- [ ] New Customers
- [ ] Sunless Sessions
- each for **Previous Day** and **Month to Date**, per salon, plus summary groups (All Salons, STC Consolidated, STC Franchisees) where the summary rows are per-salon **averages**, not totals (stored with salon count).

**Spa Engagement** (activated in Sunny):
- [ ] Spa Sessions; Total Unique Tanners; Unique Spa Tanners; Spa Beds
- [ ] Spa Per Unique %; Spa Sessions per Bed; Spa Sessions per Unique Tanner per Spa Bed; Unique Spa Tanner %
- [ ] Ranks: Spa Sessions per Bed, per Unique per Bed, Unique Spa Tanner % (RANK.EQ reproduced)
- [ ] Manager-level rollups and daily engagement series (Sunny stores them; manager names: decision D7)
- [ ] Derived Spa Conversion Rate (spa sessions / tanning traffic across two reports; needs Bed Usage or Comp data)

**Bed Usage** (off in Sunny; hub builds parser, stays off):
- [ ] salon: Total Tans, Total Beds, Per Bed Usage (recomputed, not averaged)
- [ ] per equipment level: Client Tans, Tans incl. employee, Units, Per Bed Usage, v Chain, v Bed Type, % of Salon Tans
- [ ] chain benchmarks (from the `All Salons` block) and the approved four-band classification ladder (FAST rule: shortfalls suppressed as findings, shown as figures)

**Spa Wellness** (off in Sunny):
- [ ] Total Spa Sessions, Active Spa Equipment, Equipment Types, per-equipment Sessions, vs Peer Average, for MTD / YTD / LTM (zero usage means "not installed")

### 6.2 Mapping to hub pages and tab structure

Maddie's note: "change to Reporting and Financials as separate tabs?" **Proposal: yes, separate.**
- **Home** (`/`): replace mock KPI cards with: Revenue (Sales Totals Grand Total, MTD), Tans, PPTA, EFTs, New Customers, each with an "as of <report date>" label and a "no data yet" state. The EBITDA, COGS vs target and Labor % cards stay mock-labelled (or hidden) until a P&L source exists. Locations table gains MTD revenue and tans (from Sales Totals, mapped by `salon_map`) with a stale-data badge when the latest report is older than the expected cadence.
- **Reporting** (new `/reporting`, role `reporting_viewer`): sub-tabs Comp Report, Sales Totals, Spa, Bed Usage (hidden until the family is enabled). Filters: report date/period, region (via the map), salon. Each table shows the as-of date, the file's received time, and "salons not shown: N (not in mapping)".
- **Financials** (`/financials`, unchanged, stays mock until a finance source exists).
- **Salon Details**: optional "latest figures" strip per salon (later).

### 6.3 What Financials can and cannot show from these reports
- **Can:** top-line revenue by month (Total/OTC/EFT revenue from Comp Report MTD/YTD; Sales Totals Grand Total) and a prior-year comparison where Comp supplies baseline year, replacing the revenue trend and the revenue row of the P&L, labelled "sales report", not "GAAP revenue".
- **Cannot:** COGS, labor, occupancy, marketing, other opex, EBITDA, budget variance, COGS purchase targets: none of these reports contain costs or budgets. Comp's own README states "No actual-vs-target. The workbook contains no targets." Those need a different feed (accounting export / budget file): out of scope here, a decision (D8).
- Caution: Comp Report is a recipient slice and Sales Totals' summary rows are averages; the hub must never compute company totals from a slice.

## 7. What each step needs from people

**Paulyne**
1. **Resend (Step 0 test):** Webhooks page, Add Webhook, event `email.received`, URL of a throwaway receiver (or the hub preview after build); send one test mail through the existing forward; confirm both webhooks show a delivery. Report back: works / does not. Also confirm whether an API key with receive-only permission can be created for the hub's attachment download (not documented in what I read: verify); otherwise create a separate key just for the hub so it can be revoked alone.
2. **Outlook rule:** nothing to change if fan-out works. If A2: add the second address to the forward action (and confirm the rule's report-family subject conditions are not narrowed).
3. **Approved senders and subjects:** Sunny already has them in its Vercel env (`REPORTING_APPROVED_SENDERS`, `SALES_TOTALS_APPROVED_SENDERS`, `SPA_ENGAGEMENT_APPROVED_SENDERS`, with subject fragment defaults in code: `comp report`, `sales totals`). **Do not copy secrets into the repo.** Process: Paulyne (or whoever owns Sunny's Vercel) reads the sender addresses from Sunny's project settings and enters them directly into the hub's Vercel project; Claude is never given the values. Subject fragments are public constants in Sunny's source and can be in hub code.
4. The salon list for the map (hub salon code, Sunny number, exact name as it appears in each report).
5. Decisions in section 10.

**Vercel environment variables for the hub (names only, proposed):** `REPORTING_RESEND_WEBHOOK_SECRET`, `REPORTING_RESEND_API_KEY`, `REPORTING_INGEST_DB_URL` (the `reporting_ingest` role connection string), `REPORTING_APPROVED_SENDERS`, `REPORTING_SALES_TOTALS_SENDERS`, `REPORTING_SPA_ENGAGEMENT_SENDERS`, `REPORTING_EXPECTED_RECIPIENT` (A2 only), `REPORTING_FAMILIES_ENABLED` (e.g. `comp_report,sales_totals,spa_engagement`; shadow flag `REPORTING_SHOW=off|on`). Preview and Production get **different** values.

**Supabase (reviewed before applying; nobody applies from this branch):** migration 1: schema, tables, indexes, RLS; migration 2: roles `reporting_viewer`, `reporting_financial_viewer`; migration 3: `reporting_ingest` role and `ingest_report`; migration 4: read functions; migration 5: salon map seed (data, reviewed). Review checklist includes a catalog query proving the ingest role has no table privileges.

**Rollout order**
1. Step 0 Resend test (no code).
2. Build in the hub repo against **synthetic workbooks** (section 8); unit tests; proxy exemption test.
3. Review and apply migrations to a **Supabase branch / preview** project only; then Production after sign-off.
4. Deploy to Preview; point a **test Resend webhook** at it; send synthetic mail from an allowlisted test address.
5. **Shadow mode**: Production webhook live, `REPORTING_SHOW=off`: the hub ingests and shows nothing; Paulyne compares against Sunny weekly.
6. Acceptance check passes for N consecutive deliveries (suggest 4 Sales Totals days and 1 full Comp cycle).
7. Switch `REPORTING_SHOW=on`; Reporting tab visible to `reporting_viewer`; Home KPIs flip from mock to real with the "as of" label.
8. Later: Bed Usage / Spa Wellness once Sunny enables them (needs their sender addresses).

## 8. Test plan (synthetic only)

- **Never use real salon financials.** Build synthetic `.xlsx` and `.xls`(HTML) fixtures in-process, as Sunny's `__fixtures__` do (invented figures and place names), plus a decoy sheet with the right name and the wrong markers, and a mis-headed-column case.
- **Unit:** signature (forged, stale, missing header, rotation with two signatures); sender/subject gates; attachment selection; each parser; unmapped salon is rejected; duplicate file = no change; corrected file supersedes; different date supersedes nothing; zero-salon delivery fails; oversized, zip-bomb, macro-enabled and HTML-injection files refused; no log output contains a cell value.
- **Database:** pgTAP or SQL tests on a branch: ingest role has no table privileges; unauthorised role reads nothing; `reporting_viewer` reads only through gated functions; RLS forced.
- **Proxy:** `/api/reporting/inbound-email` reachable without a session; other `/api/*` and pages still gated.
- **Contract test** like Sunny's: parser metric codes versus the migration vocabulary extracted from SQL.
- **Acceptance (hub vs Sunny, same file):** feed the **same synthetic workbook** to Sunny's Preview ingest and to the hub; export both fact sets for the mapped salons, compare per (salon, period/date, metric, basis year/window): values equal, row counts equal, rejected salons equal, period/date equal. Any difference blocks release. In shadow mode, repeat with the real forwarded mail but compare **only aggregate counts and checksums** (a hash of sorted values) in a call between Paulyne's two views, never exporting figures into chat or the repo.
- **E2E:** Playwright against seeded synthetic data for Reporting tab, Home as-of badge and the "salons not shown" banner.

## 9. Effort (working days) and risks

| Step | Days |
|---|---|
| Step 0 Resend test + Outlook check (Paulyne) | 0.5 |
| Vendor parsers, strip server-only/DB, tests, VENDORED.md | 3 |
| Webhook route, gates, signature, attachment fetch, proxy exemption | 3 |
| Migrations (schema, RLS, ingest role/function, reads), review | 4 |
| Salon map + alias seed + admin handling of rejections | 2 |
| Reporting tab + Home KPIs + stale/as-of states | 4 |
| Synthetic fixtures + acceptance harness + DB tests + E2E | 3 |
| Preview wiring, shadow period setup, fixes | 1.5 |
| **Total build** | **~21** (+ 2 to 4 weeks of shadow) |
Later: Bed Usage / Spa Wellness enable ~2; Financials from a real source: separate project.

**Risks:** (1) fan-out to two webhooks unconfirmed (mitigated by Step 0 and A2); (2) mapping quality: name-only reports; (3) template drift at the source; (4) parser copy drifting from Sunny; (5) ingest-role connection method (D3) and Supabase plan limits; (6) function time limits on large files; (7) two apps disagreeing creates mistrust: hence acceptance check and "as-of" labels; (8) showing slices as if company totals; (9) manager/employee names are personal data; (10) Sunny's sender allowlists must be re-entered by hand in the hub.

## 10. Decisions needed

- **D1** Confirm Option A (and accept A2 if Step 0 fails). Or choose B as a bridge.
- **D2** Which reports first: suggested Sales Totals, Comp, Spa Engagement; Bed Usage and Spa Wellness remain off.
- **D3** Write-path connection: direct database login for `reporting_ingest` (recommended) versus an Edge Function intermediary.
- **D4** Who can see Reporting: `hub_admin` only at first, or new `reporting_viewer` roles; region-scoped views in v1 or later.
- **D5** Store the raw files in the hub (Storage) or only hashes and parsed facts.
- **D6** Vendored copy now, shared package later (or never).
- **D7** Show manager names and per-manager rollups, or salon-level only.
- **D8** What feeds Financials costs and budget (outside these reports), and whether Home's EBITDA/COGS/Labor cards are hidden meanwhile.
- **D9** Metrics to show: the ticks in section 6.1.
- **D10** Who owns the salon map and how rejected salons are reviewed (named person and cadence).
- **D11** Shadow period length and the acceptance threshold before showing.
