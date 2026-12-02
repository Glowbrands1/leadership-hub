# Calendar tab: one calendar in three apps

Status: DRAFT design, 26 Nov 2026. Hub side built on branch `claude/calendar-tab` (this repo). The Ask Sunny and
Ask Bubbles sides follow this document (their PRs link here).

## 1. What the calendar shows

| Event | Owner (source of truth) | Date / time | Links to |
| --- | --- | --- | --- |
| Upcoming L10 meetings | **Leadership Hub** (`l10.meetings` schedule columns, new) | Each weekly occurrence: weekday + start time + length, Central time | The meeting page (Hub: `/meetings/<key>`; Ask apps: their L10 tab) |
| Form follow-ups | **Each Ask app** (`followUpDate` on the form) | The follow-up date (all-day). Due today and overdue are flagged, the same rule as the follow-up bells (`20261126001000_form_follow_up_notices.sql`) | The form |
| HR form approvals | **Each Ask app** (`src/lib/forms/hr-approval-reminders.ts`) | The approval's due date: one business day after it was sent; overdue when more than one business day has passed (the existing rule, not a new one) | The form |
| Google Reviews check | **Each Ask app** (its Google Reviews page and data) | A weekly reminder per location: **Monday 9:30 AM CT** by default, configurable (§6) | The Google Reviews page for that location |

**Not on the calendar:** time-off requests (agreed scope). No reader may return them, and each app has a test that a
time-off request with a date in range never appears.

## 2. Source of truth: each app owns its own events, nothing is copied

No event is copied into another app's database. Each app answers for its own events only:

- **The Hub** owns meetings. Sunny and Bubbles store no meeting data (as today for the L10 tab).
- **Ask Sunny** owns STC forms, approvals and Google Reviews reminders.
- **Ask Bubbles** owns BCS forms, approvals and Google Reviews reminders.

Each app's Calendar page builds the person's view **on each load** from:

```
Leadership Hub calendar  = Hub meetings (own DB)  + Ask Sunny events (signed call) + Ask Bubbles events (signed call)
Ask Sunny calendar       = Sunny events (own DB)  + Hub meetings (signed call; op "calendar")
Ask Bubbles calendar     = Bubbles events (own DB) + Hub meetings (signed call; op "calendar")
```

Ask Sunny and Ask Bubbles are separate companies and **never call each other**. Sunny's calendar never shows a BCS
form and Bubbles' never shows an STC form. The Hub is the leadership app over both companies (it already holds both
companies' L10s). It shows a person the Ask app events that **that app** allows the same email to see, labelled with
the app they come from.

## 3. Sync: signed partner endpoints, read on load

### 3a. Hub → meetings (built here)

The existing partner API, `POST /api/partner/l10`, gets a new operation:

```json
{ "op": "calendar", "email": "...", "nonce": "...", "from": "2026-11-30", "to": "2026-12-27" }
```

It uses the same signature (`l10-partner-v1`, HMAC-SHA256 over partner id, timestamp and body, ±5 minutes), the same
one-time nonce (`l10.partner_nonces`), the same per-person rate limit and the same 404 for anything unsigned, stale,
replayed or not permitted. `public.l10_partner_calendar(p_partner, p_email, p_from, p_to)` returns the weekly
occurrences of the meetings that are **both** on that partner's allowlist (`l10.partner_meetings`) **and** held by
the person (`app.has_role_for`, which is the Hub's "is in that L10" rule; hub_admin sees every allowlisted meeting). An unknown email returns
an empty list. It returns names, dates and times only, never meeting content. The range is at most 62 days.

The Hub's own page reads `public.l10_my_calendar(p_from, p_to)` as the signed-in person, with the same filter minus
the allowlist.

**Schedule data (new).** Until now a meeting had only free text (`cadence`, "Tuesdays · 90 min"). Migration
`20261212120000_l10_meeting_schedule.sql` adds `schedule_weekday` (0 = Sunday), `schedule_time` (Central),
`schedule_minutes` and `schedule_tz` (always `America/Chicago`) to `l10.meetings`. It seeds the weekday from each
cadence and the minutes from its "NN min". Only the Leadership L10's start time is known (9:00 AM, `src/lib/clock.ts`).
The other start times and the three SD L10 weekdays ("Weekly") are **not guessed**: they show as "time not set" or are
left off until a hub admin sets them with `public.l10_set_meeting_schedule(key, weekday, time, minutes)` (hub_admin
only). `cadence` stays as the display text and auto-save keeps reading it.

### 3b. Ask apps → forms, approvals, reviews (each Ask app's PR)

Each Ask app adds `POST /api/partner/calendar`, served by its own server, with **the same signing code** it already
has for the L10 partner client (`src/features/l10/partner/signature.ts`, the same fixed test vector). The Hub signs as partner id
`leadership-hub` with the **same per-app secret** it already shares with that app (`HUB_PARTNER_SECRET_ASK_SUNNY` in
the Hub = `HUB_PARTNER_SECRET` in Ask Sunny). The partner id is part of the signed text, so a request the Hub signed can never pass as one
from Ask Sunny, or the other way round. No new secret is needed. Each Ask app keeps its own nonce table and rate limit for this
endpoint and answers 404 to anything unsigned, stale, replayed or for an unknown email.

Request: `{ email, nonce, from, to }`. Response: `{ ok: true, events: CalendarEvent[] }` (contract in §5).

### 3c. Freshness and caching

- Every page load reads every source again. The page refreshes itself every **2 minutes** while it is open, and on
  focus. A change in one app shows in the other two on the next load or within 2 minutes.
- Each server keeps a **60-second in-memory cache per (person, source, range)**, so tabbing back and forth costs no more
  than one call a minute per source. Nothing is cached in a database. No cache is shared between people.
- Each outbound call has a **4-second timeout**.

### 3d. Failure behaviour

One source being down never blanks the calendar. The view shows every source that answered, plus a note per source
that did not:

> Couldn't load Ask Sunny's forms and reminders just now. Showing everything else. Refresh to try again.

A source that is not configured (no URL or secret) is left out silently in production and noted in previews. A 404
from a partner (unknown email or no access) is treated as "nothing for you there", not as an error.

## 4. Who sees what

The calendar is per person, for managers, DMs, admins and the members of each L10. Every event is filtered by the app
that owns it, using the rules that app already enforces. No new permission model is added.

| Event | Rule (owner's existing check) |
| --- | --- |
| Meetings | `app.has_role_for(user, l10.role_for(key))`, which means a member of that L10 or a hub_admin. Partner calls are also limited to that partner's allowlist. |
| Form follow-ups / approvals | Exactly the forms the person can open on that app's forms pages (their own, their salons'/stores', and more for admins/HR as today). The reader reuses the forms page's query/RLS and does not copy it. |
| Google Reviews check | One reminder per location the person manages (the Google Reviews page's own location scope). Admins see every location. |

Identity across apps is the **email**, matched case-insensitively. The Hub uses only accounts that can sign in
(`l10._partner_user`, including the email aliases from `20261206120000`). Each Ask app matches the same way it does for the L10 partner client.

## 5. Shared event contract

```ts
type CalendarEvent = {
  id: string;            // stable, source-prefixed: "hub:meeting:stc-dm:2026-12-01", "sunny:follow-up:<formId>"
  source: "leadership-hub" | "ask-sunny" | "ask-bubbles";
  kind: "meeting" | "form-follow-up" | "hr-approval" | "google-reviews" | "reminder";
  title: string;         // "STC DM L10", "Follow up: <form title>", "Check Google Reviews: <location>"
  date: string;          // YYYY-MM-DD, Central time
  startTime?: string;    // "09:00" (Central); absent = all day / time not set
  minutes?: number;
  status?: "due" | "overdue" | "upcoming";
  location?: string;     // salon / store name, when the event belongs to one
  href: string;          // absolute URL in the owning app (or a path in this app)
  meetingKey?: string;   // meetings: the Hub key, so an Ask app links to its own L10 tab
  visibility?: "only_me" | "my_team"; mine?: boolean; by?: string; reminderId?: string; // reminders
};
```

No event carries a person's private details beyond what the owning page already shows that viewer.

## 5b. The page: a month view

Modelled on the Ask Vicki calendar the owner pointed to (mechanism only; time off stays out):

- Month grid, Sunday first, with ‹ › and **Today** (`?month=YYYY-MM`; the grid is six whole weeks = 42 days, inside
  the 62-day limit). Times are Central.
- **Filter chips per type** with this month's count: Meetings, Form follow-ups, HR approvals, Review reminders.
- **Busy days stay readable** (Vicki showed "+12 more"): a day cell writes out its first two events, then counts the
  rest **per type** ("+8 follow-ups", "+2 approvals"). Picking a day lists everything on it, with links, times, the
  owning app and Overdue / Due today badges.
- Phones get the month as a day-by-day list instead of the grid.
- Due/overdue status is the owning app's, from its **one shared overdue definition** (already on main: Ask Sunny #1323,
  `read_follow_ups`; Ask Bubbles #1149): the calendar never computes a definition of its own.

## 5c. Personal reminders ("+ New event") and adding events from chat

The owner said yes (26 Nov 2026). Each app stores its own people's reminders (nothing copied); each calendar shows the
person's reminders from every app they use, through the same signed calls (`kind: "reminder"`).

- **Fields:** title (1 to 200), a Central day, an optional Central time, and **who can see it**: "Only me" (the
  default) or "My team".
- **"My team"** = the leaders above and below the person, as each app knows them:
  - Hub: the people who share at least one L10 with them (the Hub keeps no reporting lines; its L10s are its teams).
  - Ask apps: the roster: a salon/store's managers, its DM and RM, and admins of that company. Never across companies.
- **Delete:** only the owner, only in the app where it was made (other apps show it without Delete).
- **From chat:** "Add a reminder to my calendar for January 20 titled Order lamps". The AI **drafts** a card (title,
  date, time, who can see it); the person presses **Add to calendar** and the card then confirms what was added, when
  and who can see it. The AI never saves on its own (Hub: `draftReminder`; Ask apps: the same pattern as
  `propose_form`). Saving twice from one card never makes two reminders.
- **Hub storage:** `app.calendar_reminders` (migration `20261213120000_calendar_reminders.sql`), reached only through
  `calendar_reminder_save` / `_delete` / `calendar_my_reminders` (as the person) and `calendar_partner_reminders`
  (partner apps, by email); at most 60 new reminders per person per hour.

## 5d. Meeting details: day, time, length and attendees

Each L10 has one schedule, kept in the Hub (`l10.meetings.schedule_*`); the Ask apps only read it.

- **Panel:** pressing a meeting on any calendar opens its details: the day, the Central start time (or "Time not set"),
  the length, who leads it, who attends (names only, the meeting page's own list, `src/lib/meetings/config.ts`) and
  **Open the L10**.
- **Setting it:** in the Hub, a hub admin presses **Add day and time** / **Edit day and time** on the panel
  (`public.l10_set_meeting_schedule`, which refuses anyone else). In Ask Sunny and Ask Bubbles the panel is read-only,
  with **Set it in the Leadership Hub**.
- **No day set:** a meeting with no weekday is never on the grid, so the calendar lists it under **No day set** (today:
  the three STC SD L10s). Each opens its panel.
- **Readers:** `public.l10_my_meeting_schedules()` (as the person) and `public.l10_partner_meeting_schedules(partner,
  email)` (service_role, also limited to the partner's allowlist), migration `20261215120000_l10_meeting_details.sql`.
  The partner op is `meeting-schedules`. Schedule rows only, never meeting content.
- **Bloom Growth's days:** the same migration puts the STC DM L10 on Mondays and the Maintenance L10 on Wednesdays, as
  Bloom Growth lists them (the live Hub was set to these on 26 Nov 2026). The Maintenance L10 really meets every two to
  four weeks; the calendar shows it weekly.
- **AI:** the Hub's assistant reads it with `getMeetingDetails` ("who's in the BCS DM L10?", "what time is the STC DM
  L10?"); the Ask apps with `read_meeting_details` (through the partner op), with replay cases. A time or day that is not
  set is said to be not set, never guessed.

## 5e. Every L10 a person attends, and setting a day from the Ask apps

The owner, 27 Nov 2026, on Ask Sunny's Calendar as an admin, with only the STC DM L10 plotted: "can u ask it to plot the
calendar pls for all meetings recurring DM L10 etc". The partner readers were limited to `l10.partner_meetings`, the
meetings an Ask app may **open**, so the Leadership and Maintenance L10s never reached either app.

Migration `20261216120000_l10_partner_calendar_meetings.sql`:

- **`l10.partner_calendar_meetings`:** meetings an app may **show** on its Calendar without opening them. Both apps
  list the Leadership and Maintenance L10s. Content access is unchanged: only `l10.partner_meetings` lets an app read
  or save a meeting.
- **The readers:** `l10_partner_calendar` and `l10_partner_meeting_schedules` read both lists, still filtered by the
  person's role. Each row carries `opens_in_app`; when it is false, the app links the meeting to the Hub, not its own
  L10 tab. Sunny never gets a BCS meeting, and Bubbles never gets an STC one.
- **Setting a day from an Ask app:** `l10_partner_set_meeting_schedule` and the partner op `set-meeting-schedule` let
  a hub admin set a meeting's day, Central time and length, for any meeting on that app's lists. The schedule is
  stored only in the Hub, so all three apps plot it on the next load. This is how the SD L10s, which have no day in
  Bloom Growth, get one.
- **Sync:** every calendar reads every source live on each page load. There is no cache, copy or nightly job: the
  partner calls use `cache: "no-store"`, and the pages are dynamic. A form filed now, a new HR approval, a reminder or
  a meeting time therefore appears the next time the page loads.

## 5f. Editing a time: every week or only this date, and telling the attendees

The owner, 27 Nov 2026: "ability to edit times pls and make it recurring or just for that specific time and get people
notified for time changes if they are attendee for ALL apps". Migration `20261217120000_l10_meeting_time_edits.sql`.

- **Who may change a meeting's time:** its attendees (the meeting's role) and hub admins, on every path: the Hub, and
  both Ask apps through the partner API. The database checks it on every save.
- **Where to edit:** click a meeting's time on a day (or "Time not set"), or "Edit time" in the meeting panel. When the
  panel was opened from a date, the editor asks **Every week** or **Only this date (Mon, Nov 2)**.
  - **Every week** changes the weekly day, time and length.
  - **Only this date** stores an override for that one date in `l10.meeting_occurrences`: a new time and length, or
    cancelled. The weekly schedule is left alone, and clearing the override puts the date back on it.
- **Calendars and the AI:** every calendar applies the overrides. A changed date is marked (`oneOff`, shown as
  "this date"), and a cancelled date is not listed. The AI readers read the same rows.
- **Notifications:** every attendee except the person who made the change gets an in-app note of kind
  `schedule_changed`, which is on by default and can be switched off in settings. It reads, for example, "Every week:
  from Mon · time not set · 90 min to Mon 10:00 AM · 90 min" or "Mon, Nov 30 only: from 10:00 AM · 90 min to 11:30 AM
  · 90 min". Admins are told only if they attend. The Ask apps show the Hub's notes for the meetings they open, as for
  every other kind. No email is sent: the Hub has no outbound email path for notes.

## 5g. Non-attendees see a meeting's name and day only

The owner chose "B" on 27 Nov 2026: someone who does not attend a meeting sees it on the calendar by name and day only.
The time is shown too, when one is set. Opening it says only "You are not an attendee of this meeting", with no
attendees, no leader, no edit controls and no link into its content. Admins still open every meeting. Migration
`20261218120000_l10_calendar_names_for_all.sql`.

- **What `l10._calendar_as` returns:** every meeting in scope that has a day. In the Hub that is every meeting; in an
  Ask app it is that app's calendar list. Each row is marked `attending`.
  - A row for someone who does not attend has only the key, name, date, start time, length, one-off flag and time zone.
  - Such a row never has the team, cadence or people.
  - Someone with no Hub account who can see an Ask app's calendar gets these name-only rows.
- **Unchanged:** the details reader (attendees, leader, the panel, editing) and every content reader are still for
  attendees and admins only.
- **The apps:** a meeting the person does not attend shows on its day. Opening it shows only the sentence above.
- **The AI:** `getCalendar` and the Ask apps' `read_calendar` mark the meeting as not attended (`youAttend: false` /
  `you_attend: false`). The model is told to say only that the meeting exists and when.

## 6. Google Reviews reminder: day and time

Default **Monday, 9:30 AM CT**: the start of the week, after the Leadership L10 has started and before the Tuesday DM L10s, so a
DM can bring the rank and rating to Tuesday's meeting. It is configurable per app with
`CALENDAR_REVIEWS_WEEKDAY` (0 to 6, default 1) and `CALENDAR_REVIEWS_TIME` (`HH:MM`, default `09:30`), both
read on the server. It is not stored as rows: the reminder is computed for each location in range.

## 7. The AI can read it (§5 rule)

- **Ask Sunny:** agent-loop data tool `getMyCalendar({ from?, to? })` in `src/lib/ai/agent-loop/data-tools.ts`, plus an entry
  in `src/config/ai-readable-pages.ts`. It is the same reader as the page, scoped the same way (own events plus Hub meetings via
  the partner op). Replay cases, in a manager's words: "what's on my calendar this week?", "when is my next L10?",
  "do I have any follow-ups due?".
- **Ask Bubbles:** the same tool in its chat data tools (port from Ask Sunny, store ↔ salon, Form Monitoring ↔ Forms
  Register), with matching replay cases.
- **Leadership Hub:** assistant tool `getCalendar` (read-only, `src/lib/assistant/app-tools.ts`), using the same loader
  as the page.

## 8. Order of landing

1. **Hub first** (this PR): migration, `calendar` partner op, Hub Calendar page. The Ask app PRs depend on it,
   because their meeting events come from the new op. Until it is live they show "Couldn't load meetings from the
   Leadership Hub" and still show their own events.
2. Ask Sunny: `/api/partner/calendar`, Calendar tab, `getMyCalendar` tool, replay cases.
3. Ask Bubbles: ported from Ask Sunny, one commit per port: "Port from Ask Sunny (<sha>): …".
4. Set `ASK_SUNNY_URL` / `ASK_BUBBLES_URL` (server-side) in the Hub so its calendar gathers both apps.

## 9. Open questions for the owner

- Start times for the STC DM, BCS DM, BCS GM and Maintenance L10s, and weekday plus time for the three SD L10s. A hub
  admin can now set them on the Calendar (§5d); until then those meetings show "Time not set", or under "No day set".
- Should a partner's calendar also list a person's L10s that are **not** on that partner's allowlist (for example, the
  Leadership L10 in Ask Sunny)? This draft says no: the allowlist stays the boundary.

## 5h. A meeting's attendees are the people its page lists

The owner, 27 Nov 2026: "there are already attendees there". Each meeting page lists its attendees (`MEMBERS` in
`src/lib/meetings/config.ts`, by `FULL_NAMES`). Until migration `20261219120000_l10_meeting_members.sql`, opening a
meeting and its time-change notices followed only the meeting role in `app.user_roles`, so the Leadership L10's three
listed people (whose meeting role had no holders) opened it only as admins and nobody was told of its time changes.

- `l10.meeting_members` is the database's copy of `MEMBERS`, by full name. `meeting-members-sql.test.ts` fails until
  the newest migration that writes it matches `config.ts`: change a list in both, in the same pull request.
- An account is on the list when its shown name (`l10.display_name_known`) or any of its `app.person_names` matches.
- `app.has_role_for` (and so `app.has_role`, `l10.user_can_open`, every RLS policy and the partner and calendar
  readers) treats a meeting role as held by that meeting's listed attendees. No role is granted.
- `schedule_changed` notices go to the role holders and the listed attendees with an account, each once, never to the
  person who made the change.
- A listed person with no Hub role at all still signs in to `/no-access` (the sign-in gate reads roles); today every
  listed person has one.

## 5i. US holidays

The owner, 27 Nov 2026: "can you also add holidays in the calendar in all apps pls US holiday".

- One list per app, the same in all three: `src/config/holidays.ts` (Hub, Ask Sunny, Ask Bubbles each keep a copy:
  change all three together). The 11 federal holidays; a fixed-date one on a Saturday is also marked on the Friday,
  on a Sunday on the Monday, "(observed)"; and common observances (Christmas Eve, New Year's Eve, Black Friday, Easter
  Sunday, Mother's Day), "(observance)".
- Dates are worked out in code for any year (`src/lib/calendar/holidays.ts`: nth weekday, last weekday, Easter by the
  anonymous Gregorian algorithm, days after another holiday). No external API.
- Kind `holiday`: all day, its own colour and Holidays chip; an entry is its name and date only. Each app adds its own
  holidays to its own calendar; they are never sent between apps (the partner answers leave them out).
- The assistant (`getCalendar`, and `read_calendar` in the Ask apps) returns them and is told a holiday says nothing
  about whether a salon or store is open.
## 5j. The Calendar panel docked on the right

The owner, 27 Nov 2026: "also i thought i said we should have a way to minimize this and go through tabs with this open
or something and a tab that we can collapse on the right side or somethng" — the same in all three apps.

- `src/app/meetings/calendar/CalendarPanel.tsx`, mounted in the root layout for signed-in people. It reads a month with
  `loadCalendarPanelAction` (the Calendar page's own loaders, as the signed-in person), so every rule holds in it.
- Docked on the right beside the page (the page makes room); "»" collapses it to a slim "Calendar" tab on the right
  edge. Its width is dragged from its left edge (or arrow keys), 320 to 900 px, never crowding out the page. "Pop out"
  floats it (move by its header, resize by its corner); "Dock" puts it back. Mode, width and place are remembered per
  person in this browser (localStorage, wrapped). A phone gets a full-screen sheet.
- `CalendarView` takes `onMonth` / `onRefresh` so the panel moves between months and reloads in place.

## 5k. "Only this date" on any date, and for meetings with no day

The owner, 27 Nov 2026, on the SD L10s with no day set: "they should be able to edit and set time when they click on
that, either for a specific day or for all recurring".

- Migration `20261220120000_l10_one_off_any_date.sql`: `l10._set_occurrence_as` accepts any date. A date the meeting
  usually falls on works as before (its own time, or cancelled). Any other date — always, for a meeting with no weekly
  day — is an extra date, plotted by `l10._calendar_as` on that day (`one_off` true). Clearing or cancelling an extra
  date removes it. Moving a weekly meeting for one week: cancel its usual date, add the other date.
- Same rules: attendees and admins only; the other attendees are told ("Thu, Dec 3 only: from not held to 2:00 PM").
- The panel always offers "Every week" (weekday, time, length) and "Only this date" (opened from a day) or "Only one
  date" with a date picker (opened from the panel or the "No day set" list). Ask Sunny and Ask Bubbles: the same form,
  saving through `set-meeting-occurrence`.

## 5l. Every 2 weeks, and moving a date

A district manager, 1 Dec 2026: "I tried to get on Ask Sunny and change the time and date of my meetings to
Bi-weekly. I figured out how to add it to the calendar but I can't figure out how to change the date and time."

- Migration `20261226120000_l10_every_two_weeks.sql`: `l10.meetings.schedule_every_weeks` (1 or 2) and
  `schedule_first_date` (with 2: one date it is held on, on its weekday). `l10._on_schedule` is the one rule for "is
  this a regular date" (its weekday, and an even number of weeks from the first date), used by the calendar and by
  "Only this date" (an off week is an extra date, not a regular one).
- Setting the schedule takes `p_every_weeks` and `p_first_date`. Left out, what is stored is kept, so an app that does
  not know about every 2 weeks never makes a fortnightly meeting weekly again. If such an app moves the weekday, the
  first date moves to the same week. Attendees are told: "Regular schedule: from Tue 10:00 AM · 60 min to every
  other Tue 10:00 AM · 60 min (from Dec 8)".
- The schedules readers return `every_weeks` and `first_date`. The partner API's `meeting-schedules` sends them as
  `everyWeeks` and `firstDate`, and Ask Sunny and Ask Bubbles offer "Every 2 weeks" only when they see them.
- The panel's form: "The regular schedule" (Repeats: every week or every 2 weeks, with "A date it is held on"), "Only
  this date", and "Move <date> to another date" (the new date is saved first, then the old date is cancelled or
  cleared). The Ask apps have the same form, plus Edit time on the meeting's own tab.
- The assistant's meeting details say `repeats` and where to change it.
