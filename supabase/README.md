# Leadership Hub database (Supabase)

Migrations for a dedicated Leadership Hub Supabase project. Ask Sunny and Ask Bubbles use their own projects and are never touched by anything here. No data is stored in this folder.

| Migration | What it creates |
|---|---|
| `20261022120000_hub_access.sql` | `app` schema: roles (`hub_admin`, `salon_viewer`, `salon_editor`), `user_roles` linked to Supabase Auth users (with optional expiry), and `app.has_role()` |
| `20261022120100_salon_schema.sql` | `salon` schema: 17 tables (salons, rooms, equipment, HVAC, removed beds, fixtures, doors, legend, data gaps, bed models, leases, lease documents, actions, billbacks, discrepancies and their links, import history), with Row Level Security on every table |
| `20261114120000_l10_meetings.sql` | `l10` schema for L10 meetings carried over from Lovable: `meetings`, `meeting_state` (one JSON document per meeting), `meeting_recaps`; roles `meeting_leadership`, `meeting_stc_dm`, `meeting_bcs_dm`, `meeting_bcs_gm`, `meeting_maintenance`; `public.l10_my_meetings()`, `l10_load_meeting()`, `l10_save_meeting()` |
| `20261125120000_l10_auto_save_recaps.sql` | **Applied to the Leadership Hub project on 2026-11-02 (approved), with `pg_cron` enabled; the job `l10-auto-save-recaps` runs every 30 minutes.** `l10.meeting_recaps.auto_saved`; `l10.auto_save_unended_meetings()` saves a recap (marked auto-saved) for a meeting that was started, never ended, quiet for an hour and 2 hours past its planned length, and closes it like a save; `l10_end_meeting` lets a person's End replace an auto-saved recap. Scheduled every 30 minutes only if the `pg_cron` extension is enabled (a separate decision). Tests: `supabase/tests/run_l10_auto_save_tests.sh` |
| `20261126120000_l10_recap_delete.sql` | **Applied to the Leadership Hub project on 2026-11-02 (approved), unchanged, as migration `l10_recap_delete`.** Hub admins (`hub_admin`) can soft-delete and restore meeting recaps: `deleted_at` / `deleted_by` on `l10.meeting_recaps`, append-only `l10.meeting_recap_audit`, `public.l10_delete_recap()` / `l10_restore_recap()`; deleted recaps are hidden from `l10_list_recaps` and the read policy. Tests: `supabase/tests/run_l10_recap_delete_tests.sh` |
| `20261127120000_l10_tracker.sql` | **Applied to the Leadership Hub project on 2026-11-02 (approved), unchanged, as migration `l10_tracker`.** The company Quarterly Tracker as one versioned JSON document: `l10.tracker_state` and append-only `l10.tracker_history` (RLS on, closed to the API roles); `public.l10_tracker_load()` (Leadership members and hub admins), `l10_tracker_save()` (hub admins only, L1001 on a stale version), `l10_tracker_history_list()` / `l10_tracker_history_get()`. No role grants or data. Tests: `supabase/tests/run_l10_tracker_tests.sh` |
| `20261130120000_l10_partner_access.sql` | **DRAFT, not applied.** Lets a partner app (Ask Sunny) open an allowlisted meeting for one of its signed-in people. `app.has_role_for(user, role)` holds the role rule and `app.has_role` now calls it (same rules: the role or `hub_admin`, unexpired). The bodies of `l10_save_meeting`, `l10_end_meeting`, the history screen, `l10_meeting_people` and the `notifications_*` reads/marks move into internal `l10._*_as(user, …)` functions; the public functions keep their signatures and become thin wrappers passing `auth.uid()`. `l10.partner_meetings` is the allowlist, per partner app (seeded: `ask-sunny` → `stc-dm` only); `l10.partner_nonces` makes each signed request usable once. `public.l10_partner_*` take the verified partner id and the person's email, act as their Hub account (only accounts that can sign in: confirmed, not banned, not deleted) and are executable by `service_role` only. Tests: `supabase/tests/run_l10_partner_tests.sh` (re-runs every L10 suite against it, plus a Hub-vs-partner parity check of state, history, recaps and notifications) |
| `20261201120000_l10_partner_send_note.sql` | **DRAFT, not applied.** Notes from Ask Sunny's DM L10 assistant, exactly as in the Hub: `public.send_note`'s body moves into internal `l10._send_note_as(user, …)` (no grants); `send_note` keeps its signature and passes `auth.uid()`; `public.l10_partner_send_note(partner, email, meeting, recipients, text, ref)` passes the Hub user found through `l10._partner_user_for` (partner allowlist, sign-in-capable account, meeting role). Same limits: 1–500 characters, 1–10 recipients, meeting members only, one send per draft, the recipient's preference, 30 notes an hour per sender. `service_role` only. Tests: `supabase/tests/l10_partner_note_test.sql` (in `run_l10_partner_tests.sh`) |
| `20261202120000_l10_partner_admin.sql` | **DRAFT, not applied.** The Hub's admin-only controls for Ask Sunny's DM L10 tab, with the Hub's own rule (`hub_admin`): `l10_partner_whoami` also returns `is_hub_admin` (display only); recap delete/restore move into internal `l10._delete_recap_as` / `_restore_recap_as(user, …)` (the public functions keep their signatures) and `l10_partner_delete_recap` / `_restore_recap` act only on a recap of an allowlisted meeting. Restoring a version needs no SQL: as in the Hub it is an admin check plus a normal save of the old document (a new version). Tests: `l10_partner_admin_test.sql`; end to end through the real handler: `run_l10_partner_e2e_tests.sh` |
| `20261203120000_l10_stc_dm_no_reference.sql` | **DRAFT, not applied.** The STC DM L10 has no Reference (its leader asked, 13 Nov 2026). Its Business Plan (`vto`) and seats live inside its own meeting document, so every read of that meeting leaves them out (`l10_load_meeting`, now SECURITY DEFINER with the same role rule, the history functions and their internal bodies used by the partner path), and every save keeps the stored ones untouched (nothing deleted, nothing writable from that page). Signed-in users can no longer select the `data` column of `l10.meeting_state` / `l10.meeting_state_history` directly (every meeting; only the functions read documents). Other meetings unchanged. Tests: `supabase/tests/l10_stc_dm_reference_test.sql` (in `run_l10_partner_tests.sh`) |
| `20261206120000_l10_partner_email_alias.sql` | **Applied to the Leadership Hub project on 2026-11-17 (the owner asked), as migration `l10_partner_email_alias`.** `app.user_email_aliases` (closed to every API role): a second address that finds a Hub account from Ask Sunny / Ask Bubbles, for people who sign in there with a different company email. Only `l10._partner_user` reads it; Hub sign-in and roles are unchanged; an address matching more than one account matches nobody. Rows are added by an admin with SQL (first one: the owner's app address). Tests: `l10_partner_email_alias_test.sql` (in `run_l10_partner_tests.sh`) |
| `20261207120000_l10_gm_sd_meetings.sql` | **Applied to the Leadership Hub project on 2026-11-17 (the owner asked), as migration `l10_gm_sd_meetings`.** The BCS GM L10 in Ask Bubbles and the three STC SD L10s in Ask Sunny: meetings `stc-sd-one`, `stc-sd-two`, `stc-sd-three` with roles `meeting_stc_sd_one` … `_three`; no Reference on bcs-gm and the SD L10s (`l10.reference_hidden`); allowlist rows `ask-bubbles → bcs-gm`, `ask-sunny → stc-sd-one/-two/-three`. Roles granted with SQL afterwards: each STC DM on her own district's SD L10. Tests: `l10_gm_sd_meetings_test.sql` (in `run_l10_partner_tests.sh`) |
| `20261208120000_l10_bcs_gm_tuesdays.sql` | **Applied to the Leadership Hub project on 2026-11-18 (the owner asked) with SQL.** The BCS GM L10 meets on Tuesdays, as in Bloom Growth: cadence `Tuesdays · 60 min` (was Wednesdays). |
| `20261210120000_bcs_lease_documents.sql` | **Applied to the Leadership Hub project on 2026-11-24 (the owner asked), as migration `bcs_lease_documents`.** BCS lease documents for Leases → BCS Lease Book → Lease documents: private bucket `bcs-lease-documents` (25 MB, PDF only, objects at `<store key>/<uuid>.pdf`, no update or delete through the API), `leases.bcs_documents` (RLS on, closed to the API roles), `public.bcs_lease_documents()` / `bcs_lease_document_path()` (salon or reporting viewers and hub admins), `bcs_lease_register_document()` / `bcs_lease_remove_document()` (hub admins only; removal is a soft delete). No role grants or data. Tests: `supabase/tests/run_bcs_lease_documents_tests.sh` |
| `20261211120000_bcs_lease_book.sql` | **Applied to the Leadership Hub project on 2026-11-24 (the owner asked), as migration `bcs_lease_book`.** Keeps the BCS Lease Book in sync with the documents: `leases.book_state` (the whole book as one versioned JSON document; while empty the app's built-in copy is shown), append-only `leases.book_history`, and `leases.book_proposals` (changes Claude read from an uploaded document, pending a hub admin's approval). `public.bcs_lease_book_load()` (lease document readers), `bcs_lease_book_save()` (hub admins, SL409 on a stale version, marks the proposal approved), `bcs_lease_book_propose()` / `bcs_lease_book_proposals()` / `bcs_lease_book_reject()` (hub admins). All tables closed to the API roles. Needs `20261210120000`. Tests: `supabase/tests/run_bcs_lease_documents_tests.sh` |
| `20261022120200_salon_functions.sql` | `salon.load_dataset()` (import, service role only), `salon.build_dataset()` (rebuilds the page's data exactly), and `public.salon_dataset()`, the only call the page makes |

## Access model

- **Nobody signed out can read anything.** `anon` has no grants on `app` or `salon`, and `public.salon_dataset()` is not executable by `anon`.
- **Signed-in people need a role.** `public.salon_dataset()` refuses anyone without an unexpired `salon_viewer` or `hub_admin` row in `app.user_roles` (error `42501`). Every `salon` table also has an RLS policy with the same rule, so a direct query returns no rows.
- **Read-only.** No role except `service_role` can insert, update, delete or truncate. `salon_editor` is reserved for when editing is built; it does not grant reading on its own.
- **Grants are administrative.** Roles are added with SQL or a server-side admin tool using the service role. People can see only their own role rows and cannot grant themselves anything.
- **The `salon` schema is not exposed through the Data API.** Keep it that way: the page goes through `public.salon_dataset()`.

### For the Leadership Hub Login Center (later)

The Hub only needs a Supabase Auth session for the person, in the standard `@supabase/ssr` cookies on the Hub's domain, and a row in `app.user_roles`:

```sql
insert into app.user_roles (user_id, role, note)
select id, 'salon_viewer', 'Leadership review' from auth.users where email = 'person@company.com';
```

Sign-in, sign-out and session refresh belong to the Login Center. Until it exists, the page shows "Sign in required". It links to `LEADERSHIP_HUB_LOGIN_URL` when that is set.

## Test locally (no Supabase project needed)

```bash
python3 -I tools/salon-import/local_db.py check   # migrations, import, round trip, counts, access tests
python3 -I tools/salon-import/local_db.py down    # stop and delete the local database
```

This uses the Postgres server on the machine, with `supabase/tests/local_supabase_stub.sql` standing in for Supabase's roles and `auth` functions. That file is for tests only: never apply it to a hosted project. The local database lives in `data/private/local-db` (git-ignored).

## Deploying to a Supabase project (needs approval)

1. Apply the three migrations in order (Supabase MCP `apply_migration`, the Supabase CLI, or the SQL editor).
2. Import: run `select salon.load_dataset(<contents of data/private/salon-details.json>::json, <source hashes>::jsonb)` as the service role from a trusted machine. The data must not go through Git or public storage.
3. Verify against the project the same way `local_db.py` does: round trip as a viewer, counts, discrepancies, and the access tests.
4. Grant roles to the first users (see above).
5. In Vercel, set `SALON_DATA_SOURCE=supabase`, `LEADERSHIP_HUB_SUPABASE_URL` and `LEADERSHIP_HUB_SUPABASE_PUBLISHABLE_KEY` (the key is public by design; RLS protects the data). The Hub deliberately ignores the generic `NEXT_PUBLIC_SUPABASE_*` names so it can never pick up another app's project. Never put the service-role key in client code. **One reviewed exception:** the partner API (`/api/partner/l10`, see `src/lib/partner/service.server.ts`) reads `LEADERSHIP_HUB_SUPABASE_SECRET_KEY` on the server only, and can call only the `public.l10_partner_*` functions (never a table), which refuse every meeting off that partner's `l10.partner_meetings` rows. Nothing else in the app may read it (a test enforces this).

**Rollback:** set `SALON_DATA_SOURCE` back (or turn `SALON_V2` off) in Vercel. To remove the data, `drop schema salon cascade;`.

## Documents (Phase 3)

`20261110120000_lease_files.sql` creates the private `salon-documents` bucket (25 MB; PDF, docx, xlsx, PNG, JPG), the
`salon.lease_files` table, the policies on `storage.objects` (viewers read; editors insert only at
`<salon code>/<uuid>.<ext>`; nobody updates or deletes through the API) and the RPCs. It writes to the `storage`
schema, so it must be applied by a role that may (the project's `postgres` role). A Server Action (as the signed-in person) issues a one-time upload address, the browser
sends the file straight to Storage (serverless bodies are capped at 4.5 MB), and the Server Action then checks the first bytes and registers it; removing a file only marks it removed, the object stays in the bucket. The local
test database gets a minimal `storage` stand-in from `supabase/tests/local_supabase_stub.sql` (test only; the real
Storage service enforces the bucket's size and type limits itself).
