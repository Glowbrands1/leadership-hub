# People page (`/people`)

Madeline, 28 Dec 2026: one page to add, edit and remove users, set role and permissions, assign district, stores and L10
meetings, and choose which of the three sites each person uses.

**What it is.** The Hub, Ask Sunny and Ask Bubbles keep their own accounts and passwords. The page lists them as one person
(matched by sign-in email and "other emails") and saves each app through its own checks. Hub admins only, and only while
`PEOPLE_PAGE=on`. In Ask Sunny and Ask Bubbles the same person must be an administrator there too.

- The list opens on everyone who can use the Hub, Ask Sunny or Ask Bubbles. People with none, or turned off, are under
  **No access or turned off**; a search says when a match is there.
  QA's logins (`qa.…@example.com`) are only under **QA test accounts**.
- **Several salons, stores or districts:** tick every one the person covers; with more than one, choose the main one. Saving
  changes it in that app at once, and the Woven sync leaves it alone.
- **Turn off** never deletes. The Hub keeps the person's roles and meetings and puts exactly those back.
- **Attendee** puts someone on the meeting's list and lets them open it. **Can open only** gives the access without the list.
- **They will open** says what the roles really give: one extra role turns a Salon Details or meetings-only person into
  someone with the whole Hub menu (`src/lib/hub-auth.ts`).
- New Hub logins get a temporary password, shown once. No email is sent. Ask Sunny and Ask Bubbles send their own invitation.
- Every Hub change is in `app.people_changes`; the apps write their own audit log.

**Districts** (the second view). Each app keeps its own: Ask Sunny's salons, Ask Bubbles' stores (none until one is made).

- Move salons or stores, make a new district, or change who runs one. Every change has a **first day**, from the start of
  this month up to a year ahead. A report for a period that ends on or after that day uses the new district; earlier ones
  never change. A change can be cancelled until it starts; after that, make a new one.
- Access follows: a District Manager who covers "all" sees the forms of the district they run, and no longer the ones they
  handed over, even if Woven lists them. Someone given areas by hand keeps those; the page says so when it matters.
- **SD L10 scorecards**: a salon's rows move only when an admin moves them here, with every past week. Do it between
  meetings. The people move under their own L10 meetings.

**Woven** is never written to. A role or area set on this page is kept: the nightly position sync leaves it alone until an
admin ticks "Let Woven update their role and area again". A termination in Woven still turns the account off. A change made
on an app's own Users screen follows Woven as before.

**Turning off one app touches only that app.** Turning off someone's Ask Sunny or Ask Bubbles leaves their Hub access and
L10s alone, even if it was their only Ask app. When Woven terminates someone, the twice-a-day clean-up still takes their
Hub access and L10s away, unless they still have the other Ask app (`l10.apply_woven_disabled_removals()`, `20270118120000`).
For the few people whose sign-in Woven doesn't manage, turn off the Hub here too when they leave.

**Not in it.** Renaming a district (make a new one and move the salons), and a person's sign-in email.

## Going live

1. Run, in this order. None changes anyone's access, a district or a report:
   - Hub: `20270115120000_people_page.sql`, then `20270116120000_people_sd_scorecards.sql`
   - Ask Sunny: `20261229001000_reporting_district_changes.sql`
   - Ask Bubbles: `20261229001000_district_changes.sql`
2. Make two new random secrets (32 characters or more, not the bell's or the reviews'). In Vercel:
   - Hub: `HUB_USERS_SECRET_ASK_SUNNY`, `HUB_USERS_SECRET_ASK_BUBBLES`
   - Ask Sunny: `HUB_USERS_SECRET` = the first. Ask Bubbles: `HUB_USERS_SECRET` = the second.
3. Set `PEOPLE_PAGE=on` on the Hub and redeploy all three.

An app without its secret shows "not connected to this page yet"; the rest works.

**See it without any data:** `npm run build:meetings-fixture`, then
`NEXT_DIST_DIR=.next-meetings MEETINGS_DATA_SOURCE=fixture PEOPLE_PAGE=on npm run start` and open `/people` (invented people).
