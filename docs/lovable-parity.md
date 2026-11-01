# Lovable L10 app → Leadership Hub: parity checklist

Source: the Lovable project ZIP (`leadership-sync-tool`), read in full: `hooks/use-l10-meeting.ts`,
`lib/meeting-sync.ts`, `lib/access.ts`, `lib/org-chart.ts`, `components/l10/*`, `routes/*`, `lib/mcp/*`,
`.lovable/mcp/manifest.json` and the SQL migrations. No company data is in this file.

Status key: **done** · **partly** · **missing**. "DB" = needs a database change, "Storage" = needs a storage
bucket, "External" = needs an external service. Each of those needs Paulyne's approval first.
Phases: A adapter and display · B per-meeting pages on the database · C recaps · D live sync and timer · E org chart.
Extra: F attachments · G MCP server · H PDF export / Culture Index (from the meeting notes).

## 1. Meetings, access, navigation

| # | Lovable behaviour | Hub today | Phase | Needs |
|---|---|---|---|---|
| 1 | Five meetings (leadership, stc-dm, bcs-dm, bcs-gm, maintenance) with name, team, cadence, description | missing: one hard-coded "Leadership L10" page | B | DB tables exist (`l10.meetings`) |
| 2 | Home lists only the meetings the person may open; others show locked | missing | B | roles per meeting exist; person-to-role grants need approval |
| 3 | Access by person: client list (`canAccess`) plus DB policy by `meeting_members` email | missing; hub uses roles (`meeting_*`, `hub_admin` implies all) | B | grants for people without accounts |
| 4 | "Who's meeting today?" name picker (a local choice, not a login) | missing; the hub should use the signed-in person, so no picker | B | none |
| 5 | Leader per meeting (`LEADERS`): Curt for leadership, Maddie for stc-dm, Marissa for the rest; whoever starts the meeting leads it | missing | D | where the leader is stored is open |
| 6 | Per-meeting agenda: leadership has no Headlines and no To-Do List; others have all 7 sections | partly: one fixed 7-section agenda | B | none |
| 7 | Agenda sections and minutes: Business Best 5, Scorecard 5, Rocks 5, Headlines 5, To-Do 5, IDS 60, Conclude 5 | done (static list) | B | none |
| 8 | Keyboard shortcuts: N/→ next, P/← back, Space start/pause, T new to-do, I add to IDS, ? help | missing | D | none |

## 2. Meeting run: timer and flow

| # | Lovable behaviour | Hub today | Phase | Needs |
|---|---|---|---|---|
| 9 | Start meeting: clears ratings and Business Best check-offs, sets session id, leader and first section | partly: local timer only | D | none |
| 10 | Shared clock for everyone (start timestamp in the shared document); pause and resume; reset | missing (local timer) | D | where timer lives (same document or a small second one): to decide with QA |
| 11 | Per-section elapsed time and progress bar; "+5m" extends a section | missing | D | none |
| 12 | Auto-advance when a section's planned time (plus extras) runs out, with a notice; not for Conclude | missing | D | none |
| 13 | Followers' screens track the leader's section | missing | D | none |
| 14 | Next / Back buttons; section nav shows the next section's name | partly (Next button) | D | none |

## 3. Sections

| # | Lovable behaviour | Hub today | Phase | Needs |
|---|---|---|---|---|
| 15 | **Business Best**: attendee cards, check off each person as they share, All / Clear, "n/m shared" | missing | A | none |
| 16 | **Scorecard**: metric, owner, goal text, week columns newest first, sticky metric column | partly: 8 newest weeks, no sticky column | A | none |
| 17 | Scorecard cell edit (tap, Enter commits, Esc cancels, empty clears) | done | A | none |
| 18 | Cell colour in Lovable: negative value = red text; meets goal = green; misses goal but not negative = normal text. The hub shades whole cells red/green by on/off goal | partly (different look) | A | none |
| 19 | `bidirectional` goals (BCS Labor % "≈ 18%") are never flagged | done | A | none |
| 20 | Goal text per metric ("≥ 7%", "> $14") plus goalValue / higherIsBetter / format; extra `admin` field | partly: text and direction kept; `admin` not kept | A | none |
| 21 | Add week (appends an empty column dated +7 days) | done | A | none |
| 22 | Add metric form and remove metric (hover trash) | missing | A | none |
| 23 | (re-checked in code and accepted by QA on the live app) Scorecard header says "Any metric off track from goal for two weeks becomes an issue." This is **only text**; no code creates an issue | n/a (do not invent logic unless Paulyne asks) | A | none |
| 24 | **Rock review**: sections per owner ("Company Rocks", "<Name>'s Rocks"), owner picker from attendees | partly: flat list | A | none |
| 25 | Rock card: title, owner, due date, status On track / Off track / Done, lead (company rocks), notes | partly: title, owner, status; Done added; due/lead/notes not shown | A | none |
| 26 | Milestones per rock: add, tick, edit text, due date, delete; "n/m done"; overdue highlight | missing | A | none |
| 27 | Archive / restore a rock, "Show archived (n)", delete rock | missing | A | none |
| 28 | Duplicate a company rock into a person's section (copy with fresh milestones, unticked) | missing | A | none |
| 29 | Add new rock (title, owner, due date) | missing | A | none |
| 30 | **Headlines**: Customer and Employee columns, add, remove, author | missing | A | none |
| 31 | **To-do list**: add with `@Name` owner mention, owner and due date, overdue first, tick, delete | partly: tick only | A | none |
| 32 | To-do roll-over on Start: done to-dos drop off, open ones get `carryCount + 1`; at 2 or more they become an issue "Overdue to-do: …" and are marked escalated; "carried nw" badge | missing | A/B | none |
| 33 | **IDS**: add issue, discussion notes, rename, delete, solve / reopen | partly: add, solve, "solve and create to-do"; no edit, delete or notes | A | none |
| 34 | Rank 1–3: click takes the next free slot, click again clears; ranked float to the top; solving clears rank | missing | A | none |
| 35 | Solved issues stamped with the meeting session so a recap lists only what was solved in that meeting | missing | C | none |
| 36 | Attach files to an issue (25 MB limit, signed link for 1 hour, remove) in bucket `ids-files` per meeting | missing | F | Storage (new bucket and policies) |
| 37 | **Park It**: floating "Add to IDS" button, key `I`, toast "Added to IDS" | missing | A | none |
| 38 | **Convert to: To-Do / Rock / Headline** in the open issue's detail panel (`Ids.tsx`, below "Shared files"). To-Do adds a to-do with the issue title, owner "—", due "Next wk". Rock adds a company rock (On track, no milestones). Headline adds a customer headline authored "IDS". The issue is **not** solved or removed by converting (my first pass missed this; QA found it on the live app) | missing | A | none |
| 39 | **Conclude**: outstanding to-dos list, cascading message, ratings 1–10 per attendee with average | missing | C | none |
| 40 | End meeting and save recap: one recap per `(meeting, session)`, ends the meeting for everyone, toast on failure | missing | C | DB (`l10_end_meeting`) |
| 41 | "Meeting over" page: start a fresh meeting (clears ratings) or reopen; verifies the write landed | missing | C | DB |
| 42 | **Recaps** page: date, overall rating, issues solved, attendees with ratings, solved issue titles, cascade | missing | C | DB (list function) |
| 43 | **Business Plan** tab (VTO): core values, purpose, niche, 10-year, marketing strategy, 3-year, 1-year, company rocks list; editable, shared | partly: the hub has its own Business Plan page with different fields and mock data | A | the Lovable `vto` shape differs: reference tab first |
| 44 | Accountability chart per meeting (`seats`: seat, person, responsibilities, child seats; add and remove) | missing | E | none |
| 45 | **Org chart** page (company tree, expand/collapse all, responsibilities per person); access limited to Curt, Marissa, Maddie (client check only, no DB rule) | partly: stacked-level chart, responsibilities saved but not shown, no restriction | E | role rule for leadership only |
| 46 | Attendees: seeded per meeting. **Bug:** every meeting seeds the same three people | missing | B | do not copy the 3-person seed |

## 4. Data, sync and tools

| # | Lovable behaviour | Hub today | Phase | Needs |
|---|---|---|---|---|
| 47 | One shared JSON document per meeting (`meeting_state`), saved by a 300 ms debounce, whole-document upsert | partly: tables and functions exist (versioned draft), no page uses them | B | DB: versioning migration (approved, not yet applied) |
| 48 | Live updates: Postgres realtime on the table plus a 4 s poll plus refresh on focus | missing | D | polling first; realtime only if proposed and approved |
| 49 | Recaps table with `session_id` unique, `attendees`, `duration_seconds` | partly: table exists, `attendees` column drafted | C | DB |
| 50 | MCP server "jba-l10-meeting-hub" (OAuth): `list_meetings`, `get_scorecard`, `list_rocks`, `list_issues`, `add_issue`, `list_todos`, `add_todo`, `list_recaps` | missing | G | External (a server route and OAuth consent) |
| 51 | Sign-in with email and password through Supabase Auth | done (hub login) | – | none |

## 5. Lovable behaviours that should NOT be copied

1. The same 3-person attendee seed in every meeting (stc-dm and bcs-dm have 7 members each).
2. "Saved to cloud" shown even when the database refused the write (403 for non-members), so edits were lost silently.
3. Opening an empty meeting writes a default row into the database. The hub must show empty defaults and not write on open.
4. Whole-document last-writer-wins saves with no history. The hub uses versions, a stale-save error (`L1001`) and history.
5. Seeded demo content (rocks, issues, to-dos, VTO text) that looks real. The hub must show only imported or entered data.
6. Access checks that exist only in the browser (org chart limited by a name list). The hub must enforce them in the database.
7. Person picker that lets anyone choose to be "Curt". The hub uses the signed-in person.

## 6. Items from the meeting notes that Lovable does not have

| Item | Phase | Needs |
|---|---|---|
| Edit and delete issues (Lovable has rename and delete; the notes want the same) | A | none |
| Number issues 1–3 by clicking (Lovable has it) | A | none |
| Culture Index org chart showing gaps, moving positions like a real chart ("Bloom") | later | needs an example from Paulyne |
| PDF export (of recaps, scorecard, org chart) | H | none expected |
| Financials: comp report, bed usage, spa | later | needs the report definitions |
| Duplicate these meetings in Ask Sunny and Ask Bubbles | later | external: those apps share nothing with the hub on purpose |

## 7. Hub status of the data work so far

- Starter data ported to the hub pages (11 metrics × 14 weeks, 6 rocks, 3 issues, 2 to-dos, 43-seat org chart).
  This is Lovable's built-in default data, not the live data.
- Real data read from Lovable (leadership, stc-dm, maintenance, 8 recaps) is **not committed** and **not yet imported**.
  The import script is reviewed by QA first; applying it needs Paulyne's go.
- Draft migrations: versioning (`20261115120000`) and recap attendees (`20261116120000`), with local tests
  (`supabase/tests/run_l10_tests.sh`). Not applied to the project.
