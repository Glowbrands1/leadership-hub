# Leadership Hub

Leadership dashboard for **JB & Associates**: a standalone Next.js app with its
own repository, Vercel project and deployment lifecycle. It is **not** part of
Ask Sunny or Ask Bubbles, and it shares no code, database or environment
variables with them.

Built from `Leadership Hub Designs.html` ("Slate Pro"): black sidebar, gold
accents, Public Sans + JetBrains Mono.

| Section | Route | What works |
| --- | --- | --- |
| Home | `/` | Period + region filters drive KPIs and the locations table; HVAC badge and floorplan links open Salon Details; L10 item counts come from live L10 data; Ask Sunny / Ask Bubbles panel |
| L10 Meeting | `/l10` | Start/end meeting with timer and agenda steps, meeting rating, past meetings; editable scorecard (auto off-track shading); rock status toggles; to-dos; add / solve issues (optionally into a to-do) |
| Business Plan | `/business-plan` | Edit plan mode for every field (save / cancel); quarterly rocks shared with L10 |
| Org Chart | `/org-chart` | Region filter; add role; edit, fill or remove seats; dashed = open/structural seat |
| Salon Details | `/salon` | Location picker + tabs (Floorplan, HVAC, Team, Documents) synced to the URL; upload floorplan preview; add HVAC service records (status recomputes everywhere) |
| Leases | `/leases` | Region filter; computed portfolio summary; status rules (notice ≤ 90 days, expiring ≤ 12 months); row selection drives key terms + documents; add lease |
| AI Training | `/ai-training` | The JBA AI Training program (the Hub's own copy, see below): tracks of lessons by module, each in Objective / Learn / Practice / Submit blocks; submit a response, see the review; AI Policy, Best Practices, My submissions; Manage (editors): lessons, modules, pages, review |
| Financials | `/financials` | Period + region filters; KPIs, P&L with budget variance and prior year, revenue trend, COGS purchase targets. Buff City Soap: YTD / PTD card, Comp Report and Sales Totals for the seven BCS stores from the imported BCS Daily Summary / Consolidated workbooks (`src/lib/bcs`, migration `20270101120000_bcs_figures.sql`; hub admins import on Financials → Buff City Soap) |

## Data

**All data is fictitious mock data** (`src/lib/data/*`). Nothing connects to a
production database. Statuses are computed against a fixed as-of date
(`src/lib/clock.ts`, 2026-10-21) so previews and tests are deterministic.
Edits made in the UI are saved to the viewer's own browser (`localStorage`) only.

## Environment variables (optional)

| Name | Purpose |
| --- | --- |
| `NEXT_PUBLIC_ASK_SUNNY_URL` | If set, the sidebar **Ask Sunny** button links out to this URL. Otherwise it opens the Home assistant panel. |
| `NEXT_PUBLIC_ASK_BUBBLES_URL` | Same for **Ask Bubbles**. |

## Leadership Assistant (floating bubble)

A "traditional Claude" thought partner on every route (bottom-right launcher).
It reasons broadly and searches the web by default, calls **read-only report
tools** when a question is about our data, and cites every report and web
source. It can never write data, send email or notify anyone.

- UI: `src/components/AssistantBubble.tsx` + `src/components/assistant/*` (assistant-ui primitives, Tailwind).
- Server: `src/app/api/assistant/route.ts` (Vercel AI SDK `streamText`, adaptive thinking, Anthropic web search/fetch, prompt caching, ~8 steps, per-session rate limit, token counts logged without content).
- Tools (all read the hub's LIVE data as the signed-in person, through the same loaders as the pages): `src/lib/assistant/app-tools.ts` — `getMeeting` (any meeting's scorecard, rocks, to-dos, issues, headlines, business plan, seats), `getMeetingRecaps` (past meetings), `getSalonDetails` (salons, leases, HVAC), `getTracker`; `src/lib/assistant/reporting-tool.ts` — `getSalonReports` (Comp Report and Sales Totals; needs `REPORTING_SHOW=on`). No demo data. `tools.test.ts` asserts none can write.
- Memory: the conversation and a **Chat history** list (up to 40 chats, reopen or delete) live in this browser's `localStorage`; **New chat** starts a fresh one and keeps the old one in History. Nothing is stored server-side.
- Without a key, or on a deployment without Hub sign-in (sample, encrypted or private-file Salon Details), the panel says "Assistant not configured" and falls back to the offline `routeQuestion`. The route checks the caller itself, as the voice routes do: signed in to the Hub with an active role (401 / 403 otherwise, 404 without sign-in).

| Name | Purpose |
| --- | --- |
| `ANTHROPIC_API_KEY` | Required. Put it only in `.env.local` (gitignored) and Vercel env vars. |
| `AI_GATEWAY_API_KEY` | Optional. Routes through Vercel AI Gateway as `anthropic/<model>`. |
| `ASSISTANT_MODEL` | Optional, default `claude-sonnet-5-5`. **Deep think** in the panel uses `claude-opus-5-5` at high effort. |

### Partner API (Ask Sunny's STC DM L10 tab)

Ask Sunny opens the **STC DM L10** for its signed-in people with the same page as the Hub, reading and writing the
same meeting record. Ask Sunny's server calls `POST /api/partner/l10` (exempt from the sign-in proxy, exactly that
path), signed with its own secret (HMAC-SHA256 over the partner id, a timestamp (±5 minutes) and the body: email,
operation, one-time nonce, which the database accepts once). The route rate-limits per person and answers 404 to anything unsigned, stale, replayed or not permitted. Access
is the database's: the `public.l10_partner_*` functions find the person's Hub account by email (case-insensitive),
check their meeting role (only accounts that can sign in), and refuse any meeting not on that partner's
`l10.partner_meetings` rows (Ask Sunny: only `stc-dm`). Edits from Ask Sunny
write the same history and notifications as edits in the Hub. The assistant in Ask Sunny uses this deployment's system
prompt, model settings and its `getMeeting` / `getMeetingRecaps` tools through the same API (on Ask Sunny's own key).

### AI Training (`/ai-training`)

The Hub's own copy of the AI Training program Ask Sunny and Ask Bubbles run (setup: `docs/ai-training.md`). Everyone signed
in reads it, meetings-only people included; the **`ai_training_editor`** role (and `hub_admin`) sees drafts and the archive,
edits lessons, modules, tracks and pages, and reviews submissions. The database decides all of it (migration
`20261225120000_ai_training.sql`, tests `supabase/tests/run_ai_training_tests.sh`); the pages call its functions as the
signed-in person. Submissions stay in the Hub and are reviewed here.

Lessons arrive two ways: an editor writes them in **Manage training**, or an editor in Ask Sunny / Ask Bubbles ticks
**Also publish to Leadership Hub** (or presses **Publish everything to Leadership Hub**). Those apps call
`POST /api/ai-training/sync` (exempt from the sign-in proxy, exactly that path) with the shared key; the database accepts the
change only if the publishing person's email is an AI Training editor here. Same ids as the sending app, so publishing again
updates rather than duplicates. The assistant reads it with `getAiTraining`.

| Name | Purpose |
| --- | --- |
| `AI_TRAINING_SYNC_KEY` | Shared key for lessons published from Ask Sunny / Ask Bubbles: the same value as `AI_TRAINING_HUB_SYNC_KEY` there. 24+ random characters. Unset (or without `LEADERSHIP_HUB_SUPABASE_SECRET_KEY`): `/api/ai-training/sync` answers 404. |

### BCS nightly upload (`/api/reporting/bcs-intake`)

The nightly BCS report build uploads `BCS_Finished_Report_YYYY-MM-DD.xlsx` with `Authorization: Bearer <key>`; the route reads it
with the same checks and parser as **Import BCS reports** on Financials and saves it through `public.bcs_figures_import_machine`
(service role only; migration `20270103120000`, applied 15 Dec 2026). The same file twice is a no-op. How to call it: `docs/bcs-intake.md`.

| Name | Purpose |
| --- | --- |
| `BCS_INTAKE_SECRET` | Server only. The report server's key for `/api/reporting/bcs-intake`, 32+ random characters (`openssl rand -hex 32`). Unset (or without `LEADERSHIP_HUB_SUPABASE_SECRET_KEY`): the route answers 404. Approved 15 Dec 2026; the value is created by hand and never committed. |

### Company Brain links (`/admin/brain`)

Hub admins and the Leadership L10 create and revoke each person's Company Brain connector link; everyone else signed in gets a
404 (`src/lib/hub-auth.ts`). The Hub's server calls `POST {BRAIN_URL}/api/admin` (`src/lib/brain/client.server.ts`). The database
keeps only the brain's key id and status (`app.brain_links`, migration `20270112120000_brain_links.sql`, tests
`supabase/tests/run_brain_links_tests.sh`), so a full link is shown once, on creation. The access suggested for each job is in
`src/lib/brain/autofill.ts`; what a link allows and the list of departments are read from the brain every time (`list`,
`departments`) and changed there (`create`, `update`), never kept here. A person's company comes from the org chart or their
L10s, unless one is set on the page (`app.brain_companies`, migration `20270114120000_brain_companies.sql`). New directors and managers
in Ask Sunny or Ask Bubbles are listed as soon as the Woven sync brings them (twice a day), before they have a Hub
account. People without access are left off, unless a link of theirs still works.

Each link has the departments it can read and add notes to, and the stores it is limited to (none = every store). SD, ASD, GM
and AGM links must have a store; leadership and DMs always have every store. For Hub admins the stores are filled in from the
person's Ask Sunny or Ask Bubbles account, read as the People page reads them (`src/lib/brain/stores.server.ts`); otherwise
they are chosen by hand. The store codes are listed in `src/lib/brain/autofill.ts` (`STORES`): add a new store there.

The Approvals tab (`/admin/brain/approvals`) is for Hub admins only, never decided by a person's name.
It lists what waits in the brain, with approve, edit, skip, undo and each department's auto-approve switch. Claude, ChatGPT
and Grok work the same list, so it is read from the brain every time and nothing of it is stored in the Hub. Decisions are
recorded in the brain under the signed-in person's name.

| Name | Purpose |
| --- | --- |
| `BRAIN_URL` | Server only. The Company Brain's https address, no path. |
| `BRAIN_LEADERSHIP_KEY` | Server only. The brain's leadership key. Never sent to the browser. |

### Calendar (`/meetings/calendar`)

One calendar for a person across the three apps (design: `docs/calendar-design.md`). The Hub owns meetings: each L10's
weekly schedule (`schedule_weekday`, `schedule_time` CT, `schedule_minutes` on `l10.meetings`, set by a hub admin with
`public.l10_set_meeting_schedule`). The page shows the person's L10s (`public.l10_my_calendar`, their meeting roles) plus
their Ask Sunny and Ask Bubbles follow-ups, HR approvals and Google Reviews checks, read from those apps on each load
(`POST <app>/api/partner/calendar`, signed as `leadership-hub` with the app's existing `HUB_PARTNER_SECRET_<APP>`; 4 s
timeout, 60 s per-person cache). If a source fails, the page notes it and still shows the rest. Partner apps read meetings with the partner API's
`calendar` op (allowlisted meetings only). The assistant reads it with `getCalendar`. Time-off requests are never shown.

| Name | Purpose |
| --- | --- |
| `ASK_SUNNY_URL` / `ASK_BUBBLES_URL` | Server-side https origin of each Ask app for the calendar (falls back to `NEXT_PUBLIC_ASK_*_URL`). Unset, or without that app's secret: that app is left out. |

| Name | Purpose |
| --- | --- |
| `HUB_PARTNER_SECRET_ASK_SUNNY` | Ask Sunny's own secret: the same value as `HUB_PARTNER_SECRET` in Ask Sunny's Vercel project. 32+ random characters (`openssl rand -hex 32`). Each partner app gets its own `HUB_PARTNER_SECRET_<PARTNER ID>`, so one app's secret cannot sign as another. Unset: that partner gets 404. |
| `LEADERSHIP_HUB_SUPABASE_SECRET_KEY` | The Hub project's Supabase secret (service-role) key. Server only, read only by `src/lib/partner/service.server.ts`. Unset: the partner API is off (404). |

**Web search must be enabled** in the Anthropic Console organization settings
(web search and web fetch are server tools; requests fail without it). See
`.env.example` for names only.

## Deployment

Vercel project `leadership-hub` (team Glo Brands), connected to this repo.

- `preview` branch → **Preview** deployments, built automatically on push.
- `main` → **Production**. Pushes to `main` deploy to Production automatically.
- The project's Ignored Build Step is set to **Automatic**.

## Scripts

```bash
npm run dev        # local dev server
npm run check      # lint + typecheck + unit tests + production build
npm run test       # Vitest unit/component tests
npm run test:e2e   # Playwright end-to-end tests (builds must exist: npm run build)
```

In cloud sessions with a preinstalled Chromium, point Playwright at it:
`PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium npm run test:e2e`.
Review screenshots are written to `screenshots/{desktop,mobile}/`.
