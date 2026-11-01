# Lovable L10 app → Leadership Hub: parity checklist

> The honest, row-by-row result with evidence and a list of what is NOT verified is in `docs/parity-status.md`.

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
| 1 | Five meetings (leadership, stc-dm, bcs-dm, bcs-gm, maintenance) with name, team, cadence, description | **done** (`/meetings`, five meetings from `l10.meetings`) | B | DB tables exist (`l10.meetings`) |
| 2 | Home lists only the meetings the person may open; others show locked | **done** (the picker lists only the meetings the database allows; others are not shown at all) | B | roles per meeting exist; person-to-role grants need approval |
| 3 | Access by person: client list (`canAccess`) plus DB policy by `meeting_members` email | **partly**: enforced by `meeting_*` roles in the database; only the four hub admins have access today, grants for the other people are not made | B | grants for people without accounts |
| 4 | "Who's meeting today?" name picker (a local choice, not a login) | **not copied, by design** (the hub uses the signed-in person) | B | none |
| 5 | Leader per meeting (`LEADERS`): Curt for leadership, Maddie for stc-dm, Marissa for the rest; whoever starts the meeting leads it | **done** (whoever starts the meeting leads it; the leader is stored with a name to show; Lovable's fixed per-meeting leaders are not enforced) | D | where the leader is stored is open |
| 6 | Per-meeting agenda: leadership has no Headlines and no To-Do List; others have all 7 sections | **done** (leadership: no Headlines, no To-Do List) | B | none |
| 7 | Agenda sections and minutes: Business Best 5, Scorecard 5, Rocks 5, Headlines 5, To-Do 5, IDS 60, Conclude 5 | **done** (agenda sidebar with minutes and the clock) | B | none |
| 8 | Keyboard shortcuts: N/→ next, P/← back, Space start/pause, T new to-do, I add to IDS, ? help | **done** (N or →, P or ←, Space, T, I, ?; ignored while typing or when a dialog is open) | D | none |

## 2. Meeting run: timer and flow

| # | Lovable behaviour | Hub today | Phase | Needs |
|---|---|---|---|---|
| 9 | Start meeting: clears ratings and Business Best check-offs, sets session id, leader and first section | **done** (clears ratings and Business Best, rolls to-dos over, sets the session and leader) | D | none |
| 10 | Shared clock for everyone (start timestamp in the shared document); pause and resume; reset | **done**, inside the meeting document as Lovable did: one version-checked save per start, pause or section change, not one per second | D | where timer lives (same document or a small second one): to decide with QA |
| 11 | Per-section elapsed time and progress bar; "+5m" extends a section | **done** (this screen's own count per section, progress bar, +5m) | D | none |
| 12 | Auto-advance when a section's planned time (plus extras) runs out, with a notice; not for Conclude | **done** (the leader's screen moves on when time runs out, never from Conclude) | D | none |
| 13 | Followers' screens track the leader's section | **done**, by refreshing every 4 seconds and when the window regains focus (Lovable also used realtime) | D | none |
| 14 | Next / Back buttons; section nav shows the next section's name | **done** | D | none |

## 3. Sections

| # | Lovable behaviour | Hub today | Phase | Needs |
|---|---|---|---|---|
| 15 | **Business Best**: attendee cards, check off each person as they share, All / Clear, "n/m shared" | **done** (attendee cards, Shared / Not yet, All, Clear) | A | none |
| 16 | **Scorecard**: metric, owner, goal text, week columns newest first, sticky metric column | **done** (all weeks, newest first, sticky metric column, scrolls on a phone) | A | none |
| 17 | Scorecard cell edit (tap, Enter commits, Esc cancels, empty clears) | **done** | A | none |
| 18 | Cell colour in Lovable: negative value = red text; meets goal = green; misses goal but not negative = normal text. The hub shades whole cells red/green by on/off goal | **done**, in the hub's palette: negative red, met goal shaded, miss plain | A | none |
| 19 | `bidirectional` goals (BCS Labor % "≈ 18%") are never flagged | **done** | A | none |
| 20 | Goal text per metric ("≥ 7%", "> $14") plus goalValue / higherIsBetter / format; extra `admin` field | **done** (goal text, goalValue and `admin` kept in the saved document; `admin` is not shown) | A | none |
| 21 | Add week (appends an empty column dated +7 days) | **done** | A | none |
| 22 | Add metric form and remove metric (hover trash) | **done** | A | none |
| 23 | (re-checked in code and accepted by QA on the live app) Scorecard header says "Any metric off track from goal for two weeks becomes an issue." This is **only text**; no code creates an issue | n/a (do not invent logic unless Paulyne asks) | A | none |
| 24 | **Rock review**: sections per owner ("Company Rocks", "<Name>'s Rocks"), owner picker from attendees | **done** | A | none |
| 25 | Rock card: title, owner, due date, status On track / Off track / Done, lead (company rocks), notes | **done** (status On track / Off track / Done, owner, due, lead, notes) | A | none |
| 26 | Milestones per rock: add, tick, edit text, due date, delete; "n/m done"; overdue highlight | **done** | A | none |
| 27 | Archive / restore a rock, "Show archived (n)", delete rock | **done** | A | none |
| 28 | Duplicate a company rock into a person's section (copy with fresh milestones, unticked) | **done** | A | none |
| 29 | Add new rock (title, owner, due date) | **done** | A | none |
| 30 | **Headlines**: Customer and Employee columns, add, remove, author | **done** | A | none |
| 31 | **To-do list**: add with `@Name` owner mention, owner and due date, overdue first, tick, delete | **done** (roll-over on Start included) | A | none |
| 32 | To-do roll-over on Start: done to-dos drop off, open ones get `carryCount + 1`; at 2 or more they become an issue "Overdue to-do: …" and are marked escalated; "carried nw" badge | **done** (done to-dos drop off, open ones carry, two meetings old becomes an issue, never twice) | A/B | none |
| 33 | **IDS**: add issue, discussion notes, rename, delete, solve / reopen | **done** (add, rename, notes, delete, solve / reopen, search, solved collapsed) | A | none |
| 34 | Rank 1–3: click takes the next free slot, click again clears; ranked float to the top; solving clears rank | **done** | A | none |
| 35 | Solved issues stamped with the meeting session so a recap lists only what was solved in that meeting | **done**: solved issues are stamped with the meeting's session id ("pending" if solved before any Start, as in Lovable) and a recap lists only this meeting's; saving a recap moves them on | C | none |
| 36 | Attach files to an issue (25 MB limit, signed link for 1 hour, remove) in bucket `ids-files` per meeting | **done in code and applied**: attach to an issue (25 MB, pdf, docx, xlsx, pptx, png, jpg), open through a link that lasts one hour, remove (unlists it; the object stays), all through a private bucket `l10-files` whose read and add rules are the meeting's role; applied to the hosted project, no file uploaded there yet. Old Lovable file entries cannot be opened from the hub; a small follow-up from the attachments session adds the "Old file, re-attach" wording | F | Storage (new bucket and policies) |
| 37 | **Park It**: floating "Add to IDS" button, key `I`, toast "Added to IDS" | **done** (button and the I key) | A | none |
| 38 | **Convert to: To-Do / Rock / Headline** in the open issue's detail panel (`Ids.tsx`, below "Shared files"). To-Do adds a to-do with the issue title, owner "—", due "Next wk". Rock adds a company rock (On track, no milestones). Headline adds a customer headline authored "IDS". The issue is **not** solved or removed by converting (my first pass missed this; QA found it on the live app) | **done** (To-Do, Rock, Headline from the issue panel) | A | none |
| 39 | **Conclude**: outstanding to-dos list, cascading message, ratings 1–10 per attendee with average | **done** (outstanding to-dos, cascading message, ratings 1–10 with average) | C | none |
| 40 | End meeting and save recap: one recap per `(meeting, session)`, ends the meeting for everyone, toast on failure | **done in code and applied**: saves once per session, honest on failure, refuses while changes are unsaved, then marks the meeting over for everyone; `l10_end_meeting` is applied on the hosted project but has never been run there | C | DB (`l10_end_meeting`) |
| 41 | "Meeting over" page: start a fresh meeting (clears ratings) or reopen; verifies the write landed | **done** as a card on the meeting page: start a new meeting (clean ratings) or reopen it | C | DB |
| 42 | **Recaps** page: date, overall rating, issues solved, attendees with ratings, solved issue titles, cascade | **done** (`/meetings/recaps`: date, rating, issues solved, attendees with ratings, open to-dos, solved titles, cascade); the picker links to it | C | DB (list function) |
| 43 | **Business Plan** tab (VTO): core values, purpose, niche, 10-year, marketing strategy, 3-year, 1-year, company rocks list; editable, shared | **done**: core values, purpose, niche, 10-year target, marketing strategy, 3-year and 1-year lists are editable and save through the same version-checked document save; the company rocks list is read-only here (edited in Rock Review), as in Lovable. The accountability chart that Lovable puts under this tab is row 44 | A | the Lovable `vto` shape differs: reference tab first |
| 44 | Accountability chart per meeting (`seats`: seat, person, responsibilities, child seats; add and remove) | **done**: an Accountability Chart reference item in every meeting (seats, person, responsibilities, child seats; add, edit, nest, remove with everything below it); saved in the meeting document through the version-checked save, starts empty without saving | E | none |
| 45 | **Org chart** page (company tree, expand/collapse all, responsibilities per person); access limited to Curt, Marissa, Maddie (client check only, no DB rule) | **done**: `/meetings/org-chart` is a nested tree (43 seats under the CEO, expand and collapse all, one branch at a time, responsibilities, open seats shown) limited to leadership by the database (`l10_can_view_org_chart`, applied). Like Lovable the tree is fixed content in the code, not editable data. The old `/org-chart` page is unchanged and still open to every hub user | E | role rule for leadership only |
| 46 | Attendees: seeded per meeting. **Bug:** every meeting seeds the same three people | **done** (each meeting's segue list comes from its own members) | B | do not copy the 3-person seed |

## 4. Data, sync and tools

| # | Lovable behaviour | Hub today | Phase | Needs |
|---|---|---|---|---|
| 47 | One shared JSON document per meeting (`meeting_state`), saved by a 300 ms debounce, whole-document upsert | **partly**: pages load and save through the versioned database functions with merge and honest status; a history / restore screen is not built | B | DB: versioning migration (approved, not yet applied) |
| 48 | Live updates: Postgres realtime on the table plus a 4 s poll plus refresh on focus | **partly**: refresh every 4 s and on focus (a screen with unsaved edits is left alone and merges on its next save); no realtime | D | polling first; realtime only if proposed and approved |
| 49 | Recaps table with `session_id` unique, `attendees`, `duration_seconds` | **done**: `attendees` column and the end-meeting and list functions are applied | C | DB |
| 50 | MCP server "jba-l10-meeting-hub" (OAuth): `list_meetings`, `get_scorecard`, `list_rocks`, `list_issues`, `add_issue`, `list_todos`, `add_todo`, `list_recaps` | **design written** (`docs/mcp-design.md`, for review): per-person OAuth, read tools plus suggest-only writes into an approval inbox (Phase G extra: the Granola flow); nothing built | G | External (a server route and OAuth consent) |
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
| PDF export (of recaps, scorecard, org chart) | H | **done for the meeting pages and recaps**: an Export PDF button opens the browser print window (Save as PDF) with print styles (landscape, sidebar and controls hidden, a printed-on line); the org chart can reuse `PrintButton` when it lands. Not a generated file: nothing is stored or sent |
| Financials: comp report, bed usage, spa | later | needs the report definitions |
| Duplicate these meetings in Ask Sunny and Ask Bubbles | later | external: those apps share nothing with the hub on purpose |

## 7. Step 2 (Phase B + A): the new Meetings tab

New routes only: `/meetings` (picker) and `/meetings/[key]` (one page per meeting), plus one sidebar item
"L10 Meetings". The existing `/l10`, Org Chart, Business Plan, Home, Salon, Leases and Financials pages are untouched.
Reverting this step is reverting one commit.

Translation notes (what changed in the move from Lovable):
- Data goes through `public.l10_my_meetings`, `l10_load_meeting` and `l10_save_meeting` as the signed-in person (Server Components and a Server Action). No browser Supabase client, no realtime yet.
- Every save names the version it started from. If someone else saved first, the two sets of changes are merged item by item; only a clash on the same value asks the person, and the page is paused until they choose.
- The status line only says "All changes saved" after the database confirmed it, and says "Saving…" from the moment something changes. A warning shows if you try to leave with an unsaved change.
- A meeting with nothing saved shows empty lists and writes nothing until someone edits.
- Colours use the hub palette. "Add week" dates are MM/DD/YYYY as in Lovable.
- Not in this step: Conclude / recaps (C), meeting clock, leader, shortcuts and live sync (D), org chart and seats (E), attachments (F), MCP (G).

## 7b. Step 3 (Phase C): recaps (the functions are now applied; see parity-status.md)

New route `/meetings/recaps` and the Conclude section on every meeting page. The two database functions
(`l10_end_meeting`, `l10_list_recaps`) are a draft migration with tests and are **not applied** until reviewed; until then
ending a meeting on the hosted site fails honestly ("The recap was not saved") and nothing is lost.

## 7c. Step 4 (Phase D): clock, leader and live sync

Translation notes: the clock lives in the meeting document under `timer` (start time, not a running count). The
leader is the person who pressed Start, identified by their sign-in (shown by email until the hub has display names).
Other screens follow the leader's section and pick up changes by refreshing every 4 seconds and on focus; a screen with
unsaved edits is never overwritten. Section minutes are each screen's own count, as in Lovable. No Supabase realtime and
no schema exposure. Lovable's per-meeting fixed leaders (`LEADERS`) are kept in `config.ts` but not enforced.

## 8. Hub status of the data work so far

- Starter data ported to the hub pages (11 metrics × 14 weeks, 6 rocks, 3 issues, 2 to-dos, 43-seat org chart).
  This is Lovable's built-in default data, not the live data.
- Real data read from Lovable (leadership, stc-dm, maintenance, 8 recaps) is **not committed** and **not yet imported**.
  The import script is reviewed by QA first; applying it needs Paulyne's go.
- Draft migrations: versioning (`20261115120000`) and recap attendees (`20261116120000`), with local tests
  (`supabase/tests/run_l10_tests.sh`). Not applied to the project.
