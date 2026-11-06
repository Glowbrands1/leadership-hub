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
| Financials | `/financials` | Period + region filters; KPIs, P&L with budget variance and prior year, revenue trend, COGS purchase targets |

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
- Without a key the panel says "Assistant not configured" and falls back to the offline `routeQuestion`.

| Name | Purpose |
| --- | --- |
| `ANTHROPIC_API_KEY` | Required. Put it only in `.env.local` (gitignored) and Vercel env vars. |
| `AI_GATEWAY_API_KEY` | Optional. Routes through Vercel AI Gateway as `anthropic/<model>`. |
| `ASSISTANT_MODEL` | Optional, default `claude-sonnet-5-5`. **Deep think** in the panel uses `claude-opus-5-5` at high effort. |

**Web search must be enabled** in the Anthropic Console organization settings
(web search and web fetch are server tools; requests fail without it). See
`.env.example` for names only.

## Deployment

Vercel project `leadership-hub` (team Glo Brands), connected to this repo.

- `preview` branch → **Preview** deployments, built automatically on push.
- `main` → **Production**. Automatic deployments from `main` are turned off in
  `vercel.json`, so production only changes when a deployment of `main` is
  triggered deliberately (Vercel dashboard → Deployments → Redeploy, or the API).
- The project's Ignored Build Step only lets two kinds of build through:
  Production builds of `main` and Preview builds of `preview`.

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
