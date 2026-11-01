# Lovable L10 app: reference copy (read only)

A copy of the parts of the Lovable L10 app that the hub is being rebuilt from, so a coder session can read them
without the ZIP. **Nothing here is built or imported by the hub** (it lives under `docs/`). It contains no `.env`,
no keys, no Supabase client files and no meeting data. `components/l10/*` and `hooks/use-l10-meeting.ts` contain
Lovable's built-in default sample content; `lib/org-chart.ts` has the org chart (names and responsibilities).

| Path | What it is |
| --- | --- |
| `components/l10/*` | every section component (scorecard, rocks, IDS with attachments, conclude, accountability chart, ...) |
| `hooks/use-l10-meeting.ts` | state, clock, roll-over, end meeting |
| `lib/access.ts`, `lib/org-chart.ts`, `lib/meeting-sync.ts` | who belongs where, the org chart tree, the save/load calls |
| `lib/mcp/*`, `routes/mcp.ts`, `routes/[.mcp]/*`, `mcp-manifest.json` | the MCP server and its eight tools |
| `routes/*.tsx` | org chart page, meeting page, meeting-over, recaps |

The checklist of what each piece does and where the hub stands is `docs/lovable-parity.md`.
Rules for every change: additive only, nothing written to Lovable, migrations are drafts with tests until reviewed.
