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

## Deployment

- `preview` branch → Vercel **Preview** deployments (the only branch that builds).
- `main` is the production branch. Automatic deployments from `main` are turned
  off in `vercel.json`, and the project's Ignored Build Step skips any build that
  is not a Preview build of `preview`. Remove both guards only once production
  is approved.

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
