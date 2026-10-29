# Leadership Hub: Editable Data Spec (v1)

Status: **plan only, no code written.** Audience: whoever implements this (Claude Code or a person).
Source: Oct 21, 26 and 28 team meetings, plus a read of this repo and the Leadership Hub Supabase project.

> **AGENTS.md applies.** This is Next 16.4 with `cacheComponents` on. Before writing any code, read the matching guide in `node_modules/next/dist/docs/` (especially request interception, which may be `proxy.ts` rather than `middleware.ts`, plus Server Actions, caching and cookies). Do not rely on older Next.js habits.

---

## 1. Goal

Marissa, Maddie and Kurt can sign in to the Hub and **change real data in the app itself**. That means editing fields and uploading documents. Everyone else has the access their role allows, and nothing is typed into Supabase by hand.

Product rules agreed in the meetings:

1. **The Hub is the single source of truth.** Nothing feeds into it. People update it manually in the app, and the Marissa/Maddie artifacts, Bloom Growth and Lovable pages are retired once it is live.
2. **Only Maddie, Marissa and Kurt can edit.** Corey gets view access. Everyone else sees nothing unless granted.
3. **Editing must be easy for non-developers.** Access changes must not require GitHub or Claude.
4. **Claude usage is capped until Fri Oct 30.** Whatever is built should be cheap to implement and to test. See section 10.

---

## 2. Where the repo stands (QA findings)

| # | Finding | Why it matters |
|---|---|---|
| F1 | Most modules (L10, Business Plan, Org Chart, Leases, Home, Financials) read TypeScript mock data in `src/lib/data/*`, labelled fictitious. | Nothing real is in the app yet outside Salon Details. |
| F2 | Edits in those modules are saved by `src/lib/store.ts` to the **viewer's own browser** (`localStorage`). | The UI shows "saved" but nobody else sees it, and clearing the browser loses it. This is the central thing to replace. |
| F3 | **There is no sign-in.** `supabase.server.ts` only reads a session cookie. The comments defer login to a "Login Center" that doesn't exist. | Editing can't be safe without identity. Building login is **step 1**. |
| F4 | Salon Details is already well built for the database: 17 tables, RLS, `public.salon_dataset()`, import tooling, `SALON_DATA_SOURCE=supabase`. It is **read-only**. `salon_editor` is a reserved role and no write path exists. | Salon Details is the quickest win. This is the "artifact Marissa created". |
| F5 | `salon.load_dataset()` **truncates every salon table** before loading. | Once anyone edits in-app, re-running the import silently destroys their edits. It must be disabled or guarded (section 6.4). |
| F6 | The Leadership Hub Supabase project (`infkgacaecdsaidutens`, named "Leaderrship Hub") exists but is **empty**. The `app` and `salon` schemas and migrations are not applied, and the Storage bucket list is empty. | "Not connected" means the migrations were never run. Nothing has been lost. |
| F7 | That project is in **ap-south-1 (Mumbai)**. The team is in the US Midwest, and the other two projects are `us-east-1`. | Every read and write pays an intercontinental round trip. A region can't be changed in place. Decide **now**, while the project is empty, whether to recreate it in `us-east-1`. Recommended: yes, since it costs nothing today. |
| F8 | Salon `lease_documents` stores **file names only** ("documents themselves are not uploaded yet"). The Salon Floorplan "Upload plan" is a browser blob preview. | Real upload needs Supabase Storage, which is not set up. |
| F9 | Two overlapping salon models exist: mock `Location` (`src/lib/types.ts`, used by Home and the old `/salon`) and the real `SalonDataset`. Leases are also duplicated (mock `Lease` and `salon.leases`). | Without one canonical source, edits in one place won't show in the other. See D2. |
| F10 | Hosting: previews build from `preview`, production from `main` (auto-deploy off). | Previews must **not** write to the production database (section 7). |
| F11 | The Hub has no audit trail and no concurrency control. | Three editors can overwrite each other with no way to see who changed what. |

---

## 3. Decisions (resolved here, so the implementer doesn't re-ask)

| ID | Decision |
|---|---|
| D1 | **Sign-in lives inside the Hub**: Supabase Auth email + password (invite-only, no public sign-up) via `@supabase/ssr` cookies, with a `/login` page. No separate "Login Center". Magic-link is a later option. |
| D2 | **Canonical store is Supabase.** Salon Details data stays in the `salon` schema. Add new `hub` tables for L10, plan, org, and for leases only if they don't fit `salon.leases`. Home's mock `Location` list is rebuilt from `salon.salons` (name, region, address). Mock `Lease` and `Location` data are removed once replaced. |
| D3 | **Row-level edits, not whole-blob saves.** Every edit is one row change. This lets three people edit different items without overwriting each other. It also fits L10, where to-dos are ticked live in a meeting. |
| D4 | **Writes go through Next.js Server Actions → Postgres RPC functions** that check role, validate, write, and log. The browser never gets table write grants. This keeps the existing rule that `salon` is not exposed through the Data API. |
| D5 | **Files upload straight from the browser to Supabase Storage** (private bucket, signed URLs). They do not go through Vercel, whose request-body limit is small (about 4.5 MB). |
| D6 | **Last-write-wins is not acceptable.** Each editable row has a `version` (or `updated_at`) and updates are conditional (`... where version = $expected`). A conflict returns "Someone else changed this. Review and retry." |
| D7 | **Audit log** for every write: who, when, table, row, before, after. Viewable by admins. |
| D8 | Roles: keep `hub_admin`, `salon_viewer`, `salon_editor`. Add `hub_viewer`/`hub_editor` per module (L10, plan, org, leases, financials). Starting grants are in section 5. |
| D9 | Financials stays **mock and read-only** in v1. Kurt wants comp report and bed-usage dashboards, but nothing feeds into the Hub (rule 1), and that needs its own spec. Hide or label the page so it isn't mistaken for real numbers. |

---

## 4. Target architecture

```
Browser (Next client components)
  ├─ reads:   Server Components → Supabase (as the signed-in user, RLS applies)
  ├─ edits:   Server Action → validate (zod-style) → supabase.rpc('hub_*' / 'salon_*')
  └─ uploads: supabase.storage (signed upload URL, user session) → then Server Action records metadata

Supabase (Leadership Hub project)
  ├─ auth.users                 who someone is
  ├─ app.user_roles / has_role  what they may see/edit (exists)
  ├─ salon.*  (exists)          Salon Details
  ├─ hub.*    (new)             L10, business plan, org chart, (leases)
  ├─ app.audit_log (new)        every write
  └─ storage: private bucket    lease PDFs, floorplans, permits
```

Edit rights are enforced in **three places**: the Server Action (friendly errors), the RPC (`app.has_role`, authoritative) and RLS (no write policies exist for browser roles). The UI hiding Edit buttons is a convenience only.

---

## 5. Roles and permissions

| Person | Roles |
|---|---|
| Maddie, Marissa, Kurt | `hub_admin` (implies everything, including editing) |
| Corey | `hub_viewer` on every module he should see. Confirm scope (open question Q3). |
| Anyone else | No row means no access. |

- **Admin UI (v1.1):** a small `/admin/access` page, `hub_admin` only, to list users, invite by email, and grant or revoke roles with an optional expiry. This resolves Maddie's complaint that she couldn't edit anything and Pauline's concern about the GitHub/Claude route. Until it ships, grants are done with the SQL in `supabase/README.md`.
- Roles with an `expires_at` are already supported by `app.has_role`. Reuse that.
- Unauthenticated users are redirected to `/login`. Signed-in users with no role see a clear "You don't have access" page, not a blank one.

---

## 6. Work plan

Each phase is **independently shippable to the preview branch** and ends with a manual check. Do them in order.

### Phase 0: Decisions and project hygiene (no code)

- Decide F7 (region). If recreating, create the new project in `us-east-1`, delete the empty Mumbai one, and note the new URL and key.
- Decide Q1–Q4 (section 11).
- Create a second environment for previews (section 7).
- Confirm with Pauline whether her manual "chunking" in Supabase duplicates `tools/salon-import/make_dataset.py` + `salon.load_dataset()`. That pipeline already normalizes Marissa's artifact into the 17 tables. If so, her manual typing can stop and the import can be run instead (Q1).

### Phase 1: Foundation: database and sign-in

1. Apply the three existing migrations in order (`supabase/README.md` → "Deploying"). Verify with `python3 -I tools/salon-import/local_db.py check` first, which uses local Postgres and no Claude tokens.
2. Import the salon dataset through the documented service-role path. Never through Git or public storage.
3. New migration `…_audit_and_versioning.sql`:
   - `app.audit_log (id, at, user_id, table_name, row_key, action, before jsonb, after jsonb)`, with RLS: select for `hub_admin` only, no write grants to browser roles.
   - A reusable trigger function that writes audit rows on insert, update and delete for the editable tables.
4. Auth in the app:
   - `/login` (email + password, invite-only), `/logout`, and session refresh in the framework's request-interception file. **Check the Next 16 docs for its current name and rules.**
   - Cookie handling must be able to *set* cookies this time. The current `createRequestClient` deliberately cannot.
   - Gate every page except `/login`. Show the signed-in user's name and role in the sidebar.
5. Env vars (names must stay Hub-specific): `LEADERSHIP_HUB_SUPABASE_URL`, `LEADERSHIP_HUB_SUPABASE_PUBLISHABLE_KEY`, `SALON_DATA_SOURCE=supabase`. The service-role key is **never** in Vercel or client code.

**Done when:** an invited user can sign in, a user without a role sees "no access", and Salon Details loads from Supabase for a `salon_viewer`.

### Phase 2: Salon Details editing (the main goal)

Granularity, highest value first. Each is a Server Action plus an RPC that checks `salon_editor`, bumps `version`, and logs.

1. **Salon header facts**: phone, address, sq ft, as-of date, notes (`salon.salons`).
2. **HVAC units**: add, edit, retire (`salon.hvac_units`). Status recomputes as it does today.
3. **Rooms and equipment**: edit room labels, flags and equipment rows (`salon.rooms`, `room_equipment`). Floorplan geometry (x/y/w/h) stays import-only in v1.
4. **Data gaps, removed beds, legend**: add, edit and remove list items.
5. **Leases, lease actions, billbacks**: edit fields and statuses.
6. **Discrepancies**: change `status` and `handling` as an explicit, logged action. The migration comments already promise this. Never auto-resolve, and keep both source values.
7. **Equipment models** (the lamp catalogue): admin only.

Page behaviour:
- A visible **Edit** toggle per section (matching the Business Plan "Edit plan mode: save / cancel" pattern already in the app), shown only to editors.
- Forms validate before saving. Errors appear next to the field. Saving shows a confirmation and "Last edited by X, time".
- Pages re-fetch after a save so every viewer sees the change on next load.
- `build_dataset()` stays the single reader, so the existing page and its tests keep working. `salon.load_dataset()` is changed per section 6.4.

### Phase 3: Documents and floorplan uploads

- Private bucket `hub-documents`, path `salon/{salon_code}/{category}/{uuid}-{filename}`.
- Storage RLS: read for `salon_viewer`, insert and delete for `salon_editor`. No public URLs. Open files via short-lived signed URLs.
- Allow PDF, PNG, JPG and DOCX. Size limit 25 MB, enforced on the bucket **and** in the client.
- New table `salon.documents (id, salon_code, category, file_name, storage_path, size, mime, uploaded_by, uploaded_at, replaced_by)` with the same audit trigger. `salon.lease_documents` is migrated to point at it (keep the existing file-name unique rule or migrate it carefully).
- Floorplan upload replaces today's browser-only blob preview. It is saved per salon and shows beside the generated floorplan.
- Deleting a document is a soft delete (row flagged, file kept for 30 days) so a mistake can be undone.

### Phase 4: The other modules

Replace `src/lib/store.ts` (`usePersistentState`) and the hooks in `src/lib/hub-state.ts`. **Keep the hook names** (`useTodos`, `useIssues`, `useRocks` …) so views change little, but back them with the database.

New `hub` tables (all with `version`, `created_by`, `updated_by`, `updated_at`, RLS, audit trigger):

| Module | Tables | Notes |
|---|---|---|
| L10 | `hub.todos`, `hub.issues`, `hub.rocks`, `hub.measurables`, `hub.measurable_weeks`, `hub.meetings` | Scorecard weeks as rows rather than a 4-number array. Meeting start, end and rating are saved. |
| Business plan | `hub.business_plan_years` (one row per year, structured fields) | Keep prior years. Next year's plan is about to be drafted, so versioning matters. |
| Org chart | `hub.org_roles` | Seed from the **Culture Index** org chart, which the team named the source of truth. Ask Kurt whether Hub org chart is kept or removed (Q5). |
| Leases | extend `salon.leases` only; drop the mock `Lease` | Per D2. |

Seed data: **never** ship the fictitious mock data into production tables. Provide an import script for real data (Marissa's and Maddie's artifacts, Maddie's Lovable scorecard export, Bloom Growth business plan) run once by an admin.

### Phase 5: Polish and admin

- `/admin/access` (section 5).
- "Recent changes" feed from `app.audit_log`, plus the ability to restore a prior value for a field.
- Home dashboard reorganised into the quick-reference page once the tabs are filled in (Maddie's stated order).

---

## 6.4 The re-import problem (F5)

`salon.load_dataset()` replaces everything. After Phase 2 ships:
- Revoke execute from `service_role` for normal use, or add a guard: it refuses to run if any salon row has `version > 1` or `app.audit_log` contains salon edits, unless called with an explicit `force => true`.
- Document the guard in `supabase/README.md`.
- Keep the importer for **new salons** only: an `upsert`-style function that inserts missing salon codes and never overwrites existing ones.

---

## 7. Environments and safety

- **Preview deployments must not touch production data.** Use a second Supabase project (or Supabase branch) for the `preview` branch, with its own URL and key, set only on the Vercel *Preview* environment. Production keys go only on *Production*.
- Production still deploys only by a deliberate redeploy of `main` (existing `vercel.json`).
- Retire the shared-password / encrypted-file path (`SALON_DATA_SOURCE=encrypted`) in production once Supabase is live. Keep it only as a rollback.
- All migrations are in `supabase/migrations/`, forward-only, tested locally with `local_db.py` before being applied to any hosted project.
- Take a Supabase backup or export before the first production import.

---

## 8. Test plan

**Automated** (free to run, no Claude tokens): extend what exists.
- SQL tests in `tools/salon-import/local_db.py`:
  - a viewer can read but gets `42501` on any write RPC.
  - an editor can write, and `version` increments.
  - a stale `version` update is rejected.
  - the audit row is written with correct before and after.
  - an expired role is refused.
  - `anon` can't read or write anything.
  - the re-import guard blocks when edits exist.
- Vitest: Server Action validation, optimistic-conflict messages, hooks.
- Playwright (`e2e/`): sign-in redirect, no-role page, editor edits HVAC and the change survives reload, viewer sees no Edit controls, upload then signed link opens.

**Manual acceptance (Pauline, Maddie, Marissa):**
1. Marissa signs in on a phone and edits an HVAC service date.
2. Maddie, on another browser, sees it after a refresh.
3. Both edit the same field at the same time, and one gets the conflict message.
4. Corey signs in and has no Edit buttons.
5. Someone with no role is blocked.
6. Upload a lease PDF, close the browser, return on another device, and open it.
7. Admin views the audit log and restores a value.

---

## 9. Definition of done (v1)

- Maddie, Marissa and Kurt can sign in and edit Salon Details fields and upload documents, and the data persists for everyone.
- No edit survives only in a browser.
- Role changes need no code change.
- Every write is logged with who and when.
- Previews can't alter production data.
- Re-importing can't wipe edits.
- `npm run check` and the e2e suite pass.

---

## 10. Cost and effort notes (Claude limits)

- The Claude usage window resets Fri Oct 30. Implement **one phase per session** and commit between phases, so a limit hit doesn't strand half-built work.
- Phase 1 is mostly SQL and config and can be done with a cheaper model. Phase 2 repeats one pattern (form → action → RPC) many times. Build one entity fully (HVAC), then replicate it.
- Local tests (`local_db.py`, Vitest, Playwright) cost nothing in tokens. Run them before asking Claude to diagnose anything.
- Don't use Claude for bulk data entry. That is what the importer is for.

---

## 11. Open questions (need an answer before or during Phase 0)

| # | Question | Who | Default if no answer |
|---|---|---|---|
| Q1 | What exactly is Pauline entering by hand ("chunking")? Is it new content, or the same content `make_dataset.py` already imports? | Pauline | Stop manual entry and run the importer |
| Q2 | Recreate the project in `us-east-1`? | Pauline / Kurt | Yes |
| Q3 | What exactly should Corey see: all modules, or only some? Can he edit? | Maddie | View only, all modules except Financials |
| Q4 | Should Kurt, Marissa and Maddie all be `hub_admin`, or is anyone editor-only? | Maddie | All three admin |
| Q5 | Keep the Hub org chart, or drop it in favour of Culture Index as the single source? | Kurt | Keep, but seed it from Culture Index |
| Q6 | Is "business plan" 1-year and 3-year editable by all three, with history kept per year? | Maddie | Yes |
| Q7 | Who owns the real L10 scorecard data, and can Maddie export the Lovable page? | Maddie | Maddie exports |

---

## 12. Explicitly out of scope

- Ask Sunny / Ask Bubbles changes from the Oct 28 meeting (form-type permissions, "only see forms you created", HR approver role, Word export, new forms). These are separate apps and projects and need their own spec.
- Automated feeds into the Hub (Domo, Revel, Marketman, QuickBooks, Power BI) and the chat/Q&A assistant over Hub data. Revisit after v1.
- Public sign-up, SSO and multi-tenant concerns.
