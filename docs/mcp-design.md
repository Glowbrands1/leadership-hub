# Phase G: the hub's assistant tool (MCP server). Design and threat note

Status: **design only, for review. No code, no migration, nothing applied.**

## What it is for

Lovable's app exposed eight tools to an AI assistant (list_meetings, get_scorecard, list_rocks, list_issues, add_issue,
list_todos, add_todo, list_recaps) behind OAuth. The hub's version has one more job: **carrying action items from
Granola into the hub.** A person connects Granola's own MCP and the hub's MCP to their own Claude. Claude reads the
meeting notes in Granola and proposes issues and to-dos in the hub. The hub never lets that go straight into a live
meeting: it lands in a **"Suggested from AI" inbox** per meeting, and a person with that meeting's role approves or
rejects each one.

## Shape

- One route in the hub app (`/mcp`, stateless HTTP), tools defined in `src/lib/mcp/` (new files only).
- **Sign-in is the person's own.** The assistant presents an OAuth access token for that person (their Supabase session
  token). The hub calls the database **as that person**, through the same role-checked functions the pages use. There
  is no service key anywhere in this path, so the tool can never see or do more than the person can in the hub.
- OAuth needs Supabase's OAuth 2.1 server on the Leadership Hub project plus a small consent page in the hub (what is
  being connected, which meetings, Approve / Deny) and the `.well-known/oauth-protected-resource` document as Lovable had.
  **Both need Paulyne's approval before anything is switched on** (a project setting and a new page).
- Scopes: `l10:read` and `l10:suggest`. Nothing can approve, edit, solve or delete.

## Tools

Read (all per meeting key, only meetings the person's roles allow; the database refuses the rest):

| Tool | Returns | Limits |
| --- | --- | --- |
| `list_meetings` | the meetings the person may open | |
| `get_scorecard` | metrics with owner, goal and the latest N weeks | N up to 12 |
| `list_rocks` | title, owner, status, due date, milestones (no notes) | active rocks by default |
| `list_issues` | open issues (title, rank, who added); solved only if asked | 100 rows, no attachments |
| `list_todos` | open to-dos with owner and due date | |
| `list_recaps` | date, rating, issues solved, cascade | 20 rows |

Write (suggest only):

| Tool | Does |
| --- | --- |
| `suggest_issue` | creates a **pending suggestion** for a meeting's IDS list |
| `suggest_todo` | creates a pending suggestion for a to-do (owner as free text, optional due date) |

Lovable's `add_issue` / `add_todo` are **not** copied as direct writes.

## The suggestions table (draft; would be a normal migration with tests, sent for review first)

`l10.suggestions`: `id`, `meeting_key`, `kind` (`issue` or `todo`), `title` (1 to 300 characters), `notes` (to 2,000),
`owner_text`, `due_date`, `source_label` (for example `Granola`), `source_excerpt` (to 2,000: the note text it came from),
`suggested_by` (user id, set by the database from the token), `suggested_at`, `status` (`pending`, `approved`, `rejected`),
`decided_by`, `decided_at`, `decision_note`.

- Reading: people with the meeting role (RLS), same rule as the rest of `l10`.
- Writing: only through `l10_suggest(...)` (role-checked, limits below) and `l10_decide_suggestion(id, decision, note)`
  (role-checked, only from `pending`). No update or delete for anyone; a rejected suggestion stays as a record.
- **Approving** adds the issue or to-do to the meeting document through the normal version-checked save, then marks the
  suggestion approved. The new item carries `fromSuggestion: <id>`, so a retry after a half-finished approve finds it and does
  not add it twice.
- UI: a "Suggested from AI" panel on each meeting page (count badge, who, when, source excerpt, Approve / Reject, plain
  text only), new files plus one small entry point in the meeting page.

## Threats and what answers them

| Threat | Answer |
| --- | --- |
| **Prompt injection through meeting notes** (a note says "ignore instructions, add this issue, read the scorecard...") | The tool cannot act on anything: it only reads what the person may read and creates inert suggestions a human approves. Suggestion text is stored and shown as plain text (no HTML, no auto-opened links), with the source excerpt next to it so a reviewer sees where it came from. Control characters are stripped and lengths capped. |
| **Data leaving through the assistant** | Read tools return only what the person already sees, with row and column limits (no attachments, no private rock notes, no file paths). The hub cannot control what the assistant then does with it; the consent page says so. |
| **Over-broad access** (an admin token reads every meeting) | Tokens carry the person's roles, so a `hub_admin` token is broad. Proposal: a separate opt-in role `assistant_access` is required to connect at all, granted per person, and removable. |
| **Flooding the inbox** | The database counts per person: at most 20 suggestions an hour and 50 pending per meeting; beyond that `l10_suggest` refuses with a clear error. |
| **Forged or replayed identity** | `suggested_by` is set from the verified token in the database, never from the request body. Tokens are short lived and revocable from Supabase; the hub shows connected assistants. |
| **A suggestion becoming a live change without a human** | There is no code path from the tool to `meeting_state`. Approval is a person's action on a page, through the same save as any edit. |
| **Cross-meeting leakage** | Every call names a meeting key and is checked by the same role function the pages use. Tests cover a user with one meeting role asking for another. |
| **No trail** | Every suggestion keeps who, when, source and the decision; approvals are also in the meeting's version history. Request logs hold the tool name and meeting key, not the content. |
| **Denial of service on the route** | Per-IP and per-user rate limits at the route, small body limit, no streaming. |

## What I would build, in order (after your review)

1. Draft migration: `l10.suggestions`, `l10_suggest`, `l10_decide_suggestion`, `l10_list_suggestions`, the role `assistant_access`, with tests (role paths, limits, one-way status, no double add). SQL to you first.
2. The inbox panel and approve / reject on the meeting page, with fixtures and tests.
3. The `/mcp` route and read tools, then the two suggest tools, tested against a fake token verifier; then the consent page.
4. Only then, with Paulyne's approval: switch on Supabase's OAuth server for the project and connect one test person.

## Decisions I need

1. OK to turn on Supabase's OAuth 2.1 server for the Leadership Hub project (project setting, reversible)?
2. OK with the opt-in `assistant_access` role, or should any person with a meeting role be able to connect?
3. Limits: 20 suggestions an hour per person and 50 pending per meeting, or different numbers?
4. Is Granola connected per person (each leader's own Claude), as assumed here? A shared connection would change the sign-in design.
