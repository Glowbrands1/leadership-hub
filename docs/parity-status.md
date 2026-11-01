# L10 Meetings: honest status against the Lovable app

Branch `claude/quirky-dijkstra-23noes`. Row numbers are those of `docs/lovable-parity.md` (what each Lovable behaviour is).
Written at the end-to-end review pass. **Evidence** names where it is built and what proves it:
`MV` = `src/app/meetings/MeetingView.test.tsx`, `MS` = `MeetingSections.test.tsx`, `DOC` = `src/lib/meetings/doc.test.ts`,
`MERGE` = `merge.test.ts`, `TIMER` = `timer.test.ts`, `SQL` = `supabase/tests/l10_meetings_test.sql` (run by `run_l10_tests.sh`),
`BROWSER` = built app in synthetic fixture mode at 1280 px and 390 px (two browsers where it matters).

## The short version

| | Rows |
| --- | --- |
| **Built and tested** | 1, 2, 5–22, 24–34, 36–39, 41–46 |
| **Built, with a stated limit** | 3, 35, 40, 47, 48, 49 |
| **Not built here** | none |
| **Not copied, on purpose** | 4 (name picker), 23 ("two weeks off track becomes an issue" is only text in Lovable) |
| **Design only** | 50 (assistant tool, `docs/mcp-design.md`) |
| **Already existed** | 51 (hub sign-in) |

## What has NOT been verified (please read this part)

1. **Nothing has been run through the pages against the hosted project as a signed-in person.** Every browser check used the
   synthetic in-memory fixture (`MEETINGS_DATA_SOURCE=fixture`, refused on a production deployment). The database
   functions are tested in a local Postgres and were read-checked on the hosted project; the pages calling them there have
   not been exercised. Whether the hub's Vercel project has sign-in switched on (`SALON_DATA_SOURCE=supabase`) is not checked by me.
2. **Ending a meeting has never been run on the hosted project.** `l10_end_meeting` is applied and verified (grants, counts,
   advisors), but no test recap was created there on purpose. The 8 imported recaps are the only ones.
3. **The real Leadership, STC DM and Maintenance data has been shown on the pages only locally** (QA loaded the real
   document into the fixture and compared counts with the live Lovable page). I have not looked at it through the hosted pages.
4. **Only four people can open any meeting** (the hub admins). Nobody else has an account or a `meeting_*` role.
5. **The old pages are unchanged.** `/l10`, `/org-chart`, `/business-plan` and the Home page counts still read the hub's
   original mock data in the browser. Nothing links them to the new data until a decision is made (it would be its own commit).
6. **No realtime.** Other screens catch up by refreshing every 4 seconds and when the window regains focus.
7. The four attachment files are copied out of Lovable (sizes match) but are not uploaded anywhere: the private bucket does not exist yet.

## Row by row

| # | Behaviour | Status | Evidence | Limit or difference from Lovable |
| --- | --- | --- | --- | --- |
| 1 | Five meetings | done | `/meetings` picker; BROWSER (5 cards with member chips) | |
| 2 | Only meetings you may open | done | `listMyMeetings` via `l10_my_meetings`; SQL §10 (stc member sees one, no-role none, admin five) | Meetings you cannot open are not shown at all (Lovable showed them locked) |
| 3 | Access by person | partly | SQL §2, §6, §10 | Enforced by roles in the database; no grants exist beyond the four admins |
| 4 | Name picker | not copied | | The hub uses the signed-in person |
| 5 | Leader | done | TIMER (starter leads), MV "start meeting ... leader" | Whoever starts leads, shown by sign-in email; Lovable's fixed leaders are not enforced |
| 6 | Per-meeting agenda | done | MV "leadership has no headlines or to-do sections", DOC agenda | |
| 7 | Agenda and minutes | done | MV, BROWSER | |
| 8 | Keyboard shortcuts | done | MV "keyboard shortcuts ... never while typing" | |
| 9 | Start meeting | done | TIMER startMeeting, MV | |
| 10 | Shared clock | done | TIMER, MV (pause/resume, server-time test), BROWSER (two browsers) | One save per start, pause or section change; remaining skew is network delay |
| 11 | Section time, progress, +5m | done | MV (+5m), BROWSER | Per-screen count, as in Lovable |
| 12 | Auto-advance | done | MV "only the leader advances ... once per section", follower test | Leader's screen only |
| 13 | Followers track the leader | done | MV "followers open on the section ...", "... follow after the next refresh", BROWSER | Via refresh, not realtime |
| 14 | Next / Back | done | MV, MS | |
| 15 | Business Best | done | MV (segue lists, All), DOC attendees | Roles shown only where known |
| 16 | Scorecard layout | done | DOC, MV "edits a scorecard cell", BROWSER (390 px scrolls inside the table) | |
| 17 | Edit a cell | done | MV "edits a scorecard cell and adds a week", DOC parseCell | |
| 18 | Cell colours | done | DOC cellTone, MV `data-tone` | Hub palette, not Lovable's green |
| 19 | Bidirectional goals | done | DOC | |
| 20 | Goal text and fields | done | DOC readDoc keeps unknown keys; MV payload keeps them | `admin` is kept, not shown |
| 21 | Add week | done | DOC addWeek, MV | |
| 22 | Add / remove metric | done | MS "adds a metric ... and removes one" | |
| 23 | Two weeks off track | not copied | | Only a line of text in Lovable |
| 24 | Rocks by owner | done | DOC rockSections, MS | |
| 25 | Rock card fields and status | done | MS status cycle to Done | |
| 26 | Milestones | done | MS "adds, ticks and removes milestones" | |
| 27 | Archive, restore, delete | done | MS | |
| 28 | Duplicate a company rock | done | DOC, MS | |
| 29 | Add a rock | done | MS | |
| 30 | Headlines | done | MS | |
| 31 | To-dos | done | DOC parseMention/sortTodos, MS | |
| 32 | To-do roll-over | done | TIMER | |
| 33 | IDS | done | MS add/rename/notes/delete/search, MV solve | |
| 34 | Rank 1 to 3 | done | DOC cycleRank, MV ranking | |
| 35 | Solved-in-this-meeting stamping | built, limit | DOC buildRecap/markRecapped, MV conclude | Uses the meeting's real session id since the clock exists; issues solved before any Start carry "pending", as in Lovable |
| 36 | Attachments | done (limits) | `SharedFiles.tsx`, `files.ts`, `files.server.ts`, `files-actions.ts`; `files.test.ts`, `files.server.test.ts`, `MeetingFiles.test.tsx` (the meeting key reaches the upload), SQL `l10_files_test.sql`; bucket applied (private, 25 MB, 6 types, read and insert rules only, path check rejects `..`, unknown meetings, bad extensions) | No file has been uploaded on the hosted project; the 4 old files are for Paulyne to attach; old Lovable file entries show "attach it again" and can be unlisted (`SharedFiles.test.tsx`); the type check on file contents runs in the app, not in the bucket rules |
| 37 | Park It | done | MV (key I, parking an issue) | |
| 38 | Convert to To-Do / Rock / Headline | done | MV (To-Do), MS (Rock, Headline) | |
| 39 | Conclude | done | MV "concluding" tests | |
| 40 | End meeting and recap | built, limit | MV (once per session, failure honest, refuses while unsaved), SQL §7d (role, limits, idempotent) | Applied to the hosted project, never run there |
| 41 | Meeting over | done | MV "meeting over card" | A card on the meeting page, not a separate page |
| 42 | Recaps page | done | BROWSER (fixture), PDF check | |
| 43 | Business Plan | done | `BusinessPlan.tsx`; MS "business plan tab (editable)" (5 tests: core focus, core values, 3-year and 1-year items, company rocks list, empty meeting) | The accountability chart Lovable shows under it is row 44 |
| 44 | Accountability chart | done | `AccountabilityChart.tsx`; `AccountabilityChart.test.tsx` (sidebar item, add seat/person/responsibility/child with version, remove seat removes the seats below), `seats.test.ts` | Merged from the org chart session (fe8239f) |
| 45 | Org chart | done | `/meetings/org-chart`; `OrgChartTree.test.tsx`, `orgTree.test.ts` (43 seats nested, expand and collapse all), `OrgChartGate.test.tsx` (no role: no seat names in the response), SQL `l10_org_chart_test.sql` (leadership member and hub_admin yes; maintenance-only, no role, expired grant and signed-out no) | Applied to the hosted project. Fixed content in code, as in Lovable. The old `/org-chart` page is unchanged and still open to every hub user |
| 46 | Attendees per meeting | done | DOC "come from the meeting's own members" | Fixes Lovable's 3-person seed |
| 47 | One document per meeting, saved | built, limit | MERGE, MV (version, merge, conflict, failure), SQL §3–§5 | No history or restore screen yet (history table exists) |
| 48 | Live updates | built, limit | MV (refresh, no overwrite of unsaved edits) | Polling every 4 s and on focus |
| 49 | Recaps table | built, limit | SQL §7c, §7d | Applied; see row 40 |
| 50 | Assistant tool | design only | `docs/mcp-design.md` | Needs decisions listed there |
| 51 | Sign-in | existing | | Not changed |

Also done and not a Lovable row: Export PDF (browser print, tested in `PrintButton.test.tsx` and by generating real PDFs: one landscape
page each, no sidebar text), a no-write-on-open rule (MV, BROWSER), honest save status with a leave warning (MV), and five
database migrations applied with tests (meetings, versioning, recap attendees, recaps, org chart access, files).

## Where this differs from Lovable on purpose

Hub palette and wording kept where Lovable's was kept; no name picker; meetings you cannot open are hidden; versioned saves
with a merge instead of last-writer-wins; the status line never says "saved" before the database confirmed it; opening a meeting
never writes; every meeting's attendees come from its own members; attachments and the assistant tool wait for approvals.
