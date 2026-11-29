# @mentions and notifications: design note (nothing built, nothing applied)

Status: proposal for Paulyne's decisions. No code, no migration, no database change. Branch `claude/hub-notifications-plan`.

## In plain words (for Paulyne)

- Typing **@** in meeting text opens a short list of the people who can open that meeting. Pick a name and that person gets a note in the Hub: a **bell with a number** in the top bar and a **Notifications page** listing what happened, each linking to the meeting.
- People are also told when **a to-do is given to them**, when **a rock of theirs** is added or changes status or milestones, when an **issue** is added or solved in a meeting they are in, and when a **recap** is saved. Not "everything": routine typing is never announced.
- Each person can switch each kind on or off. You never get a note about your own change. Several changes to the same thing arrive as one note, not twenty.
- A note only shows a short excerpt and a link. If someone later loses access to a meeting, its notes disappear for them. Nobody can read meeting text they could not already open.
- **Email or phone alerts are not part of the first version.** They need an email service we do not have (Supabase's built-in mailer only reaches our own team and is rate limited). They wait for the SMTP decision (Resend or Microsoft 365).
- **Decisions needed from you** are listed at the end (nine short questions).

## 1. What to notify (default list) and settings

| Kind | Who gets it | Default |
| --- | --- | --- |
| `mention` | the person picked with @ in an issue note, to-do text, rock note, headline or the cascade message | on |
| `todo_assigned` | the owner of a to-do someone else added or reassigned to them | on |
| `rock_added` / `rock_changed` | the owner of a rock: it was added for them, its status changed, or a milestone was added, ticked or removed | on |
| `issue_added` / `issue_solved` | members of that meeting | on for issues solved, off for issues added (chatty) |
| `item_added` / `item_resolved` / `item_archived` (23 Nov 2026) | members of that meeting | on: a to-do, rock or headline is added; a to-do ticked done or a rock marked done; a rock archived. `issue_added` is on by default since the same day. Paulyne: "notifications for all people attendees when someone resolve or add or archived something". Migration `20261209120000_notifications_meeting_activity` |
| `recap_saved` | members of that meeting | on |
| `ai_suggestion` | the person an assistant suggestion is waiting for | on, only once that feature exists (today it is design only) |
| `edited` ("someone edited something of mine") | owner of the item | off by default; one note per item per 15 minutes |

Per-person switches live in a small table `app.notification_prefs(user_id, kind, enabled)`; a missing row means the default above. A settings page lists the kinds with one toggle each.

**Avoiding noise**
- No self-notification: the person who saved is never a recipient.
- Changes are found by **comparing the meeting document before and after a version-checked save**, inside the database (see 3), never per keystroke. Autosave (about every second) produces many versions; the diff only reports what is new relative to the previous version.
- A mention is created only when an @-pick adds a *new* mention token to a field (partial typing never notifies, and re-saving unchanged text does not repeat it).
- Dedupe: while a note is unread, the same kind about the same item for the same person updates that note (new excerpt, "x times") instead of adding another. Read notes older than 15 minutes may be followed by a fresh one.
- Hard cap: at most 100 notes per person per hour; beyond that they are folded into one "and N more".

## 2. Who is who

Meeting text holds names ("Madeline Patterson", sometimes only "Maddie"); accounts hold an email and `app.profiles.display_name`. Guessing from text is how wrong people get notified, so:

- **Mentions store the account id, not the name.** The @-picker inserts a token such as `@[Madeline Patterson|<user id>]`; the page shows it as a name chip, plain text elsewhere (PDF, recap). Typing a name by hand does nothing.
- **Existing to-do/rock owners** are names. A one-time mapping table `app.person_names(user_id, name)` (filled by an admin: "Madeline Patterson" → her account) links a meeting name to an account. Exact match on `display_name` is used as a convenience suggestion only; an admin confirms it. Known data issue to fix first: one account is stored as "Pauline Camacho" instead of "Paulyne" (waiting for approval).
- **No account yet** (for example a member listed in the meeting but not yet invited): the @-picker offers them greyed out as "no account yet", the text keeps their plain name, and **no notification is created**. When their account is mapped later, earlier items are not back-filled.

## 3. Where notifications live

- **In-app first.** Table `app.notifications` (id, recipient, kind, meeting key, item id, short excerpt of at most 140 characters, actor id, created_at, read_at, count). Bell with unread count in the top bar (and the slim meeting bar), a `/notifications` page (newest first, mark read, mark all read), refreshed on page load, focus and every 60 seconds (no realtime, as elsewhere).
- **Written only by the database.** Row-level security: a person can `select` only their own rows and `update read_at` on them; nobody can `insert` or `delete` through the API. Rows are created only by a `SECURITY DEFINER` function, `l10.record_changes(meeting_key, old_doc, new_doc, actor)`, called **inside `l10_save_meeting`, in the same transaction as the version check**. Because the comparison happens where the save happens, a browser cannot invent a notification for someone else, and a failed or stale save creates none. (The comparison is plain SQL over the document's arrays, matched by item id; it is tested like the existing `run_l10_tests.sh` suites.) Recap notes come from `l10_end_meeting` the same way.
- **Later, parked:** email and push. Needs custom SMTP and a per-person delivery setting; an outbox table fed by the same function is the natural place. Not designed further until that decision.

## 4. The @-picker in the existing text fields

- Type `@` in a notes/text/cascade field: a small list (combobox pattern: `role="listbox"`, arrow keys, Enter to pick, Esc to close, type to filter) of the people who can open **this** meeting (a function `l10_meeting_people(key)` returns id and display name; only callable by someone who can open that meeting). On phones the list opens above the keyboard as a bottom sheet with 44 px rows.
- Plain `textarea`/`input` fields stay plain: the token is stored as text, shown as a chip only in read views. No rich-text editor, no HTML stored or rendered (text is escaped by React; tokens are parsed with a strict pattern).
- Works with the keyboard only and with a screen reader (announces "3 people match"); falls back to normal typing if the list cannot load.
- The existing `@Name` shortcut that sets a to-do's owner keeps working unchanged.

## 5. Security

- A note stores only meeting key, item id and a short excerpt, never the document. The notifications page and bell show a note **only while the person still holds that meeting's role** (the same `has_role` check as the meeting itself, inside the read policy), so losing access hides the notes and their excerpts at once. The link opens the meeting through its normal access check.
- A mention never reveals text: picking someone who cannot open the meeting is impossible (the picker only lists people who can), and a token for a person without access is ignored by the recorder.
- Excerpts are plain text, length-limited, escaped on display; no links or HTML are rendered from them.
- Rate limits: the per-person hourly cap above, plus a cap of 20 new notes created by one save, so a pasted block cannot flood anyone.
- No notification-setting or note data is exposed to anyone else; admins see nothing extra.

## 6. Effort, risks, decisions

**Phases (days of work including tests and a hosted check)**

| Phase | What | Days |
| --- | --- | --- |
| 1 | Tables, prefs, name mapping, diff function inside the save, SQL tests (draft migration, reviewed before applying) | 3 |
| 2 | Bell, Notifications page, settings page, mark read | 2 |
| 3 | @-picker, tokens, chips in views and PDF | 3 |
| 4 | Dedupe/digest polish, caps, accessibility pass, browser checks at 1280/390 | 1.5 |
| Later | Email/push (after SMTP decision), AI-suggestion notes (after that feature exists) | 2+ |

About **9.5 days** for the in-app version.

**Risks.** The diff lives in the save function, which every edit passes through: a bug there could slow or block saves (mitigation: SQL tests, a size guard, and recording is wrapped so a failure in it is logged but cannot fail the save). Names without accounts mean some people get nothing until mapped. Noise is the main product risk: start with the conservative defaults and review after two weeks.

**Decisions for Paulyne**
1. Are the default kinds right (especially issues added: off; edited: off)?
2. Should admins be notified of everything in all meetings, or only as members?
3. Mention picker: only people who can open that meeting (recommended), or anyone in the company?
4. Who maps meeting names to accounts (an admin screen, or I draft the SQL for you to approve)?
5. Should people with no account yet be notified later, when they get one (back-fill), or never?
6. How long to keep read notes (suggest 90 days)?
7. Digest: is "one note per item until read" acceptable instead of every change?
8. Email later: Resend or Microsoft 365 SMTP, and which kinds may email (suggest mention and to-do assigned only)?
9. Approve a bell in the top bar and the slim meeting bar (managers see it too)?
