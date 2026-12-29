# People page (`/people`)

Madeline, 28 Dec 2026: one page to add, edit and remove users, set role and permissions, assign district, stores and L10
meetings, and choose which of the three sites each person uses.

**What it is.** The Hub, Ask Sunny and Ask Bubbles keep their own accounts and passwords. The page lists them as one person
(matched by sign-in email and "other emails") and saves each app through its own checks. Hub admins only, and only while
`PEOPLE_PAGE=on`. In Ask Sunny and Ask Bubbles the same person must be an administrator there too.

- **Turn off** never deletes. The Hub keeps the person's roles and meetings and puts exactly those back.
- **Attendee** puts someone on the meeting's list and lets them open it. **Can open only** gives the access without the list.
- **They will open** says what the roles really give: one extra role turns a Salon Details or meetings-only person into
  someone with the whole Hub menu (`src/lib/hub-auth.ts`).
- New Hub logins get a temporary password, shown once. No email is sent. Ask Sunny and Ask Bubbles send their own invitation.
- Every Hub change is in `app.people_changes`; the apps write their own audit log.

**Not in it yet.** Changing which salons are in a district, dated changes, and overriding Woven. A person's sign-in email.

## Going live

1. Run `supabase/migrations/20270115120000_people_page.sql` on the Hub database. It changes nobody's access.
2. Make two new random secrets (32 characters or more, not the bell's or the reviews'). In Vercel:
   - Hub: `HUB_USERS_SECRET_ASK_SUNNY`, `HUB_USERS_SECRET_ASK_BUBBLES`
   - Ask Sunny: `HUB_USERS_SECRET` = the first. Ask Bubbles: `HUB_USERS_SECRET` = the second.
3. Set `PEOPLE_PAGE=on` on the Hub and redeploy all three.

An app without its secret shows "not connected to this page yet"; the rest works.

**See it without any data:** `npm run build:meetings-fixture`, then
`NEXT_DIST_DIR=.next-meetings MEETINGS_DATA_SOURCE=fixture PEOPLE_PAGE=on npm run start` and open `/people` (invented people).
