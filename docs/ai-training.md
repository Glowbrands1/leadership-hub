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

Status: steps 1 and 3 were done on 3 Dec 2026 (the migration applied to the Hub's project; the sync key set on all three
apps).

Not in this version (Ask Sunny has them): bell notifications for new lessons, and the twice-monthly AI assignment tracker.
Editors also see the count waiting for review on the AI Training page and in Manage training.
