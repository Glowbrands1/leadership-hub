# AI Training in the Leadership Hub: turning it on

The pages ship with the code; nothing shows real lessons until these steps are done. Synthetic fixture mode
(`npm run build:meetings-fixture`) shows an example program without any of them.

1. **Apply the migration** `supabase/migrations/20261225120000_ai_training.sql` to the Hub's Supabase project (it is a
   DRAFT until the owner says yes). It is additive: a new `ai_training` schema, the `ai_training_editor` role, and
   role-checked functions. Run `supabase/tests/run_ai_training_tests.sh` first; it applies it to a throwaway Postgres.
2. **Name the editors**: grant `ai_training_editor` to each person who edits lessons and reviews submissions (hub admins
   already can):
   ```sql
   insert into app.user_roles (user_id, role, note)
   select id, 'ai_training_editor', 'AI Training editor' from auth.users where lower(email) = lower('<their sign-in email>');
   ```
3. **Let Ask Sunny and Ask Bubbles publish here** (optional; editors can also write lessons in Manage training):
   - Hub (Vercel): `AI_TRAINING_SYNC_KEY` = a new random value (`openssl rand -hex 32`); `LEADERSHIP_HUB_SUPABASE_SECRET_KEY`
     must be set (it already is where the partner API is on).
   - Ask Sunny and Ask Bubbles (Vercel): `AI_TRAINING_HUB_SYNC_URL` = the Hub's https address, `AI_TRAINING_HUB_SYNC_KEY` =
     the same value as the Hub's `AI_TRAINING_SYNC_KEY`.
   - The person publishing must be an AI Training editor in **both** apps, with the same email (the Hub checks it by email).
4. **Fill it once**: an editor in Ask Sunny opens Manage training and presses **Publish everything to Leadership Hub**.
   After that, tick **Also publish to Leadership Hub** when saving a lesson, module or page there.

What does not cross: submissions and reviews (each app keeps its own), deletes and reordering (do them in each app), and a
track the Hub already has keeps the Hub's own name and order.

**Reviewers hear of new work** (`20261227120000_ai_training_submission_notify`): each person who holds the
`ai_training_editor` role itself gets a bell note when someone submits, or re-sends work after "changes requested". Hub
admins can review but are not all notified; grant `ai_training_editor` (step 2) to the people who should hear. Each person
can switch it off in Notification settings. Ask Sunny and Ask Bubbles never see these notes through the partner API.

**Files on a response** (`20261228120000_ai_training_submission_files`): a response takes written text, a link and/or up
to 5 files (PDF, Word, Excel, PowerPoint, PNG, JPG; 25 MB each), as in Ask Sunny and Ask Bubbles. A manager wrote on 7 Dec
2026: "I can see the option to submit, but I cannot attach a document." The files go from the browser straight to the
private bucket `ai-training-files`, in the author's own folder (`<user id>/<random>-<name>`); the author and AI Training
reviewers (and hub admins) can open them, through a one-hour link. Nobody deletes a stored file through the app: removing
it from a response only takes it off the list. The Hub Assistant's getAiTraining names the files a response was sent with
(never their storage paths). The migration is additive and keeps the old submit/edit functions working, so it can be
applied before or after the app is deployed.

**Work submitted in Ask Sunny and Ask Bubbles** (`20261229120000_ai_training_remote_notify`, `src/lib/ai-training/remote.ts`).
Madeline, 7 Dec 2026: "when AI submissions happen on bubbles or sunny, its not showing on my leadership hub. can you ensure
these are all connected?" A submission stays stored in the app it was made in; the Hub reads it live:

- Manage training → Submissions lists the Hub's own work and each app's, with an "Ask Sunny" / "Ask Bubbles" badge. The
  pending count (here and on the AI Training page) includes them. Approve / Request changes saves the review in that app,
  under the Hub reviewer's name, so the person who submitted sees it there as before. Files open through that app.
- When work arrives in Ask Sunny or Ask Bubbles (new, or sent again after "changes requested"), that app calls
  `POST /api/ai-training/notify` here, and every AI Training editor (`ai_training_editor`) gets the usual bell:
  "<name> submitted their AI Training work in Ask Sunny".
- The Hub calls each app's `POST /api/ai-training/review-bridge` (list / review / open_file) only for someone the Hub's
  database says can edit AI Training; the app checks that person's email against ITS OWN editor list too.
- If an app cannot be reached, Manage training says so and shows the rest.
- The Hub Assistant's getAiTraining gives editors the same merged list (`submittedIn`).

Settings (all three apps): `AI_TRAINING_REVIEW_KEY`, one shared random value of 24+ characters, different from both sync
keys. On the Hub also `AI_TRAINING_SUNNY_URL` and `AI_TRAINING_BUBBLES_URL` (each app's https address). Without them
everything above is off and the notify endpoint answers 404.

**A track for named people only** (`20270111120000_ai_training_restricted_tracks`). Madeline, 23 Dec 2026, asked that only
named people have the Claude training. A track with `restricted = true` is seen only by the people in
`ai_training.track_viewers`; hub admins and editors who are not on that list do not see it either. To change who is on it:
```sql
insert into ai_training.track_viewers (track_id, user_id)
select t.id, u.id from ai_training.tracks t, auth.users u
where t.slug = 'claude' and lower(u.email) = lower('<their sign-in email>') on conflict do nothing;
```
Remove a person with a matching `delete`. Ask Sunny and Ask Bubbles keep their own list (`AI_TRAINING_CLAUDE_VIEWER_EMAILS`
in Vercel): change all three.

Status: steps 1 and 3 were done on 3 Dec 2026 (the migration applied to the Hub's project; the sync key set on all three
apps).

Not in this version (Ask Sunny has them): bell notifications for new lessons, and the twice-monthly AI assignment tracker.
Editors also see the count waiting for review on the AI Training page and in Manage training.
