# Salon Details: Upload-to-Rebuild and Edit Spec

**Hand-off document for the coding agent.** It is self-contained: read it top to bottom before writing code.
Status: spec only. Nothing described here is built yet.
Related background (optional): [`EDITING_SPEC.md`](./EDITING_SPEC.md) covers the other Hub pages. This document replaces its Salon Details parts.

> **AGENTS.md applies.** This is Next.js 16.4 with `cacheComponents` on and has breaking changes from older versions. Before writing code, read the matching guide in `node_modules/next/dist/docs/` (Server Actions, route handlers, caching and revalidation, cookies, request interception). Follow its deprecation notices.

---

## 1. The goal, in plain words

The Leadership Hub (this repo, a Next.js app for JB & Associates) contains a **Salon Details** page for the 15 Sun Tan City salons. It was designed by Marissa as a standalone web page and rebuilt in the Hub with identical looks. Today it is **read-only**. Marissa still maintains it outside the Hub: she changes source spreadsheets, runs a Python build, and republishes the page by hand.

**We want the Hub to replace that routine.** Two capabilities, covering **every detail on the page**:

1. **Upload to rebuild.** An authorised person uploads the source files (Excel workbooks and a CSV). The Hub reads them and **rebuilds all the pages in the same look as the current dashboard**, after a review screen. This must cover *every detail the sources contain*, not a subset.
2. **Edit button.** An authorised person can press **Edit** and change **any individual detail** directly in the page: a phone number, a room's bed, an HVAC unit, a lease date. The change saves for everyone.

Plus a supporting capability: **upload documents** (lease PDFs, permits, floorplans) to a salon.

Who and why (from the Oct 21, 26 and 28 team meetings):
- Marissa, Maddie and Kurt are the leaders who need to keep it current. Corey gets view access. Nobody else sees it unless granted.
- "The appropriate users will have access to keep it updated, so it will be **removed from an artifact completely**." The Hub becomes the single source of truth.
- "**Change as little as possible about it**, because we like the setup right now." Look, layout and behaviour must stay identical.
- The team wants no one to need GitHub or Claude to change data or permissions.
- The Claude usage budget is tight. Tests must run locally without Claude, and the work should be done in small phases.

---

## 2. Non-negotiables

1. **Visual and behavioural parity.** The page keeps its current look. The existing parity test (`e2e/salon-details-parity.spec.ts`) must stay green in every phase. Do not redesign.
2. **Calculated stays calculated.** Overview cards (Rooms, UV Beds, Spray, Spa, Footprint), HVAC age and status, lease day counts, portfolio roll-ups and **Data Gaps** are derived from the data. They are never typed in.
3. **Real data never goes in git, logs, builds or public storage.** Only code is committed. Uploaded files live in private Supabase Storage. `tools/salon-import/check_leaks.py` must keep passing and be extended to cover the new code.
4. **Nothing is overwritten silently.** An upload produces a reviewable change list. A person's manual edit is never replaced by a later upload unless a reviewer accepts that. Every change is logged and can be undone.
5. **The database enforces permissions.** UI hiding of buttons is a convenience only. Row Level Security and RPC role checks are authoritative.
6. **Scope is the Leadership Hub's Salon Details only.** Not Ask Sunny, not Ask Bubbles, not the other Hub pages.

---

## 3. What exists today (do not rebuild)

| Piece | Location | State |
|---|---|---|
| Salon Details page | `src/app/salon/_details/*`, `src/lib/salon/calc.ts`, `types.ts` | Done, read-only, parity-tested. Keep. Enabled by `SALON_V2`. |
| Database schema, 17 tables in schema `salon`, plus `app` roles | `supabase/migrations/2026102212*.sql` | Written and locally tested. **Not applied** to the hosted project. Read-only. |
| Readers | `salon.build_dataset()`, `public.salon_dataset()` | The page's one read call. |
| First-load importer | `tools/salon-import/make_dataset.py`, `salon.load_dataset()` | Loads from Marissa's *published page* plus a baseline. `load_dataset()` **truncates every salon table**. |
| Marissa's Python pipeline | `tools/salon-import/build/*.py`, `template.html` | Byte-identical to her ZIP. Reads the five source files. |
| Local DB test harness | `tools/salon-import/local_db.py` | Runs migrations and access tests on local Postgres with no Supabase project. |
| Hosting | Vercel: `preview` branch to Preview, `main` to Production (auto-deploy off) | See section 9. |
| Supabase project | "Leaderrship Hub", `infkgacaecdsaidutens`, region `ap-south-1` (Mumbai) | **Empty**: no tables, no migrations applied, no storage buckets. |
| Sign-in | none | `supabase.server.ts` only *reads* a session cookie. A "Login Center" is referenced but does not exist. |
| Roles | `app.roles`: `hub_admin`, `salon_viewer`, `salon_editor` (reserved) | `salon_editor` grants nothing yet. |

---

## 4. Verified facts about the sources and the data

These were checked on Oct 29 against the real files Marissa supplied. Trust them, and re-verify only if the files change.

### 4.1 The five source files

| File | What it contains | Fed into |
|---|---|---|
| `SALON DETAILS (August 31, 2026).xlsx` | **21 sheets.** 15 salon floor-plan sheets, plus `UV Beds`, `Beds` (about 195 rows of lamp specs, no merges) and four to ignore. | Rooms, geometry, beds and serials, dimensions, fixtures, doors, legend, removed beds, sq ft, phone, address, sheet date |
| `STC TV sizes.xlsx` | One sheet: store name, TV 1 (behind counter), TV 2 (lobby wall), a free-text note column. | TV sizes and note |
| `Assets Export 20261006.csv` | About 49 asset rows with a long header (Status, Tag Number, Location, Manufacturer, Model, Serial #, HVAC Size, HVAC Manufactured Date, …). | HVAC units |
| `Lease_Portfolio_Master.xlsx` | 7 sheets: Start Here, Critical Dates, HVAC Tracker, CAM & Cost Controls, Landlord Directory, Service Frequency Matrix, Action Register. | Lease tab, portfolio Leases, lease actions |
| `HVAC Quick Reference - Sun Tan City.xlsx` | 2 sheets: HVAC Quick Reference, Open Billbacks. | "Who pays" summary, billbacks |

**The 15 salon sheets (exact names):** `KS - LAW`, `KS - MAN`, `KS - OP`, `KS - SHA`, `NE - GI`, `NE - KEARNEY`, `NE - L27`, `NE - L-O`, `NE - L-PL`, `NE - O-C`, `NE - O-M`, `NE - O-P`, `MO - LIB`, `MO - StJoe`, `MO-Wornall` (note the inconsistent spacing).
**Four sheets must be ignored on purpose:** `Crunch`, `KS - OLA` (hidden), `O-Q St (Closed)`, `OLD WORNALL!`. Salon codes: `KS-LAW KS-MAN KS-OP KS-SHA MO-LIB MO-STJ MO-WOR NE-GI NE-KEA NE-L27 NE-LO NE-LPL NE-OC NE-OM NE-OP`.

### 4.2 How the floor plan is read (so a port is feasible)
The salon sheets draw each floor plan as **coloured, merged cells on a grid** (26 to 70 merged ranges, 5 to 9 fill colours per sheet). The parser reads cells, merges, fill colours, column widths and row heights, keeps relative positions, and converts to pixel positions (columns × 7.2, rows × 1.7, rounded to 0.1). Fill colour maps to bed level. Fixture codes (EX, F, T, S, M, R, OD, mw …) become markers. Plans are to position, not to scale.

### 4.3 Two datasets exist: the package build (baseline) and the published page (the truth today)
- **Package build (the ZIP, `salons.json` and `salon-details.html` in Marissa's Oct 21 package).** This is what her Python scripts produce from the five source files. It holds exactly: 15 salons, 387 rooms, 49 HVAC units, 47 gaps, 240 fixtures, 33 doors, 30 bed models, 15 leases, 21 actions, 6 billbacks. The repo treats it as the **baseline**.
- **Published page (the live artifact, `STC_Salon_Details.html`) is the truth the Hub serves today.** It differs from the package build in **47 room records** (41 spa labels, 6 equipment changes) and in the **gap lists of two salons** (Kearney shows 2 gaps and Lincoln O shows 2 in the Hub; the package build gives 1 and 3). `make_dataset.py` keeps the live values and stores the baseline value beside them (`room.baseline`, `salon.baselineGaps`). Total gaps are 47 either way.
- The data shape is `src/lib/salon/types.ts` (`SalonDataset`).
- QA note (Oct 29): QA's real-data tests (size, speed, exact round trip, gap rules) ran on the **package build**, not the published page. They remain valid for those purposes, but anything about the 47 room differences or the 23 discrepancies needs the private bundle.

### 4.4 Reproducibility: what a rebuild gives
Rebuilding from the five source files with Marissa's scripts reproduces the published data **exactly for models, leases, actions, billbacks and lease meta**. It differs only in **geometry: 36 of 387 rooms (10 salons) have x or y off by exactly 0.1**, plus some fixture and door positions in 5 salons. Also, her own ZIP is older than her published page, and a rebuild from the ZIP drops **47 room records** (41 spa labels, 6 equipment changes) that the published page has. **So the first load must come from the published data, not from the workbook.**

### 4.5 Things that are hard-coded in Python and are NOT read from any file
In `build.py` and `parse.py` (these are real data, and they must move out of code into the database so they can be edited and survive uploads):

| Hard-coded item | Where | Hub treatment |
|---|---|---|
| **Bed model and lamp library** (`MODELS`, 30 models, lamp lists, lamp notes) | `build.py` | Table `salon.equipment_models`, editable (admin). Seed once from the published data. |
| **TV sizes** (a typed dictionary; the TV workbook matches it but is not actually read) | `build.py` | **Read the TV workbook for real** during upload. |
| **Per-salon notes:** `extraGaps` (hand-written gap text, e.g. for St. Joseph) and `removedNote` | `build.py` `NOTES` | Editable per-salon "manual gap notes" and "removed beds note". See 4.6. |
| **Lease tonnage minimums** (`MINTONS`: Lincoln 27th, Lawrence, Pacific) | `build.py` | Editable lease field. |
| **Sheet name to salon code map** and map-column overrides (`MAPCOL_OVERRIDE`) | `parse.py` | Config table, admin-editable. |
| **Fill colour to bed level map**, fixture code tables, level text map | `parse.py`, `build.py` | Config tables. |
| **Lease location name to salon code map** (aliases like Meridian Park, Harvey Oaks, Eagle Run) | `build_lease.py` | Config table. |
| **Lease PDF file names by salon** | `lease_docs.json` | Seed `salon.lease_documents`. |

### 4.6 Data Gaps are computed, plus hand-written extras
The build writes a gap whenever sources disagree. The rules (build.py lines ~175 to 230): a room on the map with no equipment or serial; a room marked Empty that still lists a bed; a room marked inactive; a room coloured or labelled Level N whose bed is a different level; equipment listed for a room that isn't drawn; a bed with no serial; no dimensions on file for a room; the dimension table lists rooms not on the map, or no dimension table at all; empty rooms; a declared count ("4ea") that doesn't match the rooms listed; no square footage; emergency lights in the legend but not placed on the map; the sheet's date not ending in 2026 (stale); an HVAC unit with no make or serial; no HVAC units in the asset export. **Plus** the hand-written `extraGaps`.

The Lease tab's numbered **"gaps and risks"** are a different thing: stored text from the Lease Portfolio Master.

---

## 5. Architecture

```
Browser (existing Salon Details client components)
  reads   -> Server Component -> supabase.rpc('salon_dataset') as the signed-in user (RLS applies)
  edits   -> Server Action -> validate -> supabase.rpc('salon_update_*')   (role check, version check, audit)
  uploads -> browser -> Supabase Storage directly (signed upload URL)       (never through a Vercel request body)
             then Server Action -> parse -> stage -> review -> apply (RPC, one transaction)

Supabase (Leadership Hub project)
  auth.users, app.user_roles, app.has_role()      who may do what
  salon.*                                         the data (now with stable ids, versions, snapshots)
  salon.import_batches / import_changes           staged uploads awaiting review
  app.audit_log                                   every write
  Storage: private buckets salon-sources, salon-documents
```

The page keeps reading **one** function, `build_dataset()`, so the existing components and tests keep working. Gap rules and calculated values stay in TypeScript (`calc.ts`, new `gaps.ts`).

---

## 6. Data model changes (forward-only migrations, tested with `local_db.py` first)

1. **Stable row ids.** Today rows are keyed by `(salon_code, sort)` and room links use `room_id` (blank for unnumbered spaces). Adding or deleting a row would shift everything after it, and edits could not refer to a row. Add `id uuid primary key default gen_random_uuid()` to rooms, room_equipment, hvac_units, removed_beds, fixtures, doors, legend_items, lease_documents, lease_actions, billbacks and manual gap notes. Keep `sort` as display order only. Re-point discrepancy links and equipment-to-room references at ids.
2. **Row metadata** on every editable table: `version int not null default 1`, `origin text check (origin in ('import','manual'))`, `source_snapshot jsonb` (the values from the **last import**, used for the three-way merge in section 7), `updated_by uuid`, `updated_at timestamptz`.
3. **Config tables** replacing the hard-coded maps in 4.5: `salon.source_sheets` (sheet name, salon code, map-column override, `ignored boolean`), `salon.fill_levels`, `salon.fixture_codes`, `salon.lease_location_map`. Admin-editable.
4. **Hand-written content:** `salon.manual_gap_notes (id, salon_code, text, ...)`; `removedNote` stays on `salon.salons`; `leaseMinTons` stays on the lease row.
5. **Import staging:** `salon.import_batches (id, source_kind, file_name, sha256, storage_path, uploaded_by, status in staged|applied|rejected|undone, counts, created_at)` and `salon.import_changes (batch_id, table_name, row_id or natural_key, kind in add|change|remove, field_changes jsonb, status in pending|accepted|rejected|conflict)`.
6. **Documents:** `salon.documents (id, salon_code, category, file_name, storage_path, size, mime, uploaded_by, uploaded_at, deleted_at)`; `lease_documents` links to it by file name.
7. **Discrepancies** (the "23 items awaiting confirmation" register): add `resolved_by`, `resolved_at`, `resolution_note`; extend status with `confirmed` and `resolved`. Both source values are always kept.
8. **Audit:** `app.audit_log (id, at, user_id, table_name, row_id, action, before jsonb, after jsonb, batch_id)` with a trigger on every editable table. Readable by `hub_admin` only.
9. **Write RPCs** `salon_update_*`, `salon_add_*`, `salon_remove_*`: security definer, require `salon_editor` or `hub_admin`, take the **expected version**, run `... where version = $expected`, bump `version`, set `origin = 'manual'`, and return the row. A stale version returns a conflict error. **No write grants for browser roles.**
10. **Fix `salon.load_dataset()`:** it must refuse to run if any salon row has `version > 1` or `origin = 'manual'` unless called with an explicit force flag. It stays only for the one-time baseline load.

---

## 7. Feature 1: Upload to rebuild (every detail)

### 7.1 Coverage: every source maps to every field it contains

| Source | Table(s) and what is updated | Tabs affected |
|---|---|---|
| Salon workbook, per salon sheet | `salons` (phone, address, sheet date, sq ft, brand code, sheet name), `rooms` (label, level, map label, dimensions, flags, **geometry**), `room_equipment` (model, serial, time, variant, notes, installed, mfg), `removed_beds`, `fixtures`, `doors`, `legend_items`, fixture counts | Overview, Floor Plan, Equipment, Dimensions, Safety & Systems |
| Salon workbook, `Beds` and `UV Beds` sheets | `equipment_models` lamp lists and totals, **only where the sheet provides them**. The agent must first determine, from `build.py`, which model fields come from these sheets and which were typed into code. Typed ones are seeded once and never overwritten by an upload. | Equipment, Bed Models & Lamps |
| TV workbook | `salons.tv` (counter, lobby, note), matched by store name to salon code, with trailing spaces, mixed case and unit variations (`42` vs `42"`) normalised | Overview, Safety & Systems |
| Assets export CSV | `hvac_units` (tag, make, model, tons, style, serial, type, duct, fuel, location, manufactured date, installed, retired flag and date), matched by tag and salon | HVAC, Portfolio HVAC |
| Lease Portfolio Master | `leases` (critical dates, status, required action, owner), HVAC lease terms and gaps and risks, CAM, landlord directory, service frequency, `lease_actions` | Lease, Portfolio Leases |
| HVAC Quick Reference | the "who pays" summary on the lease row, and `billbacks` | HVAC, Lease, Portfolio Leases |
| Documents | file names matched to `lease_documents` | Documents, Lease |

Any detail that comes from a source file can be refreshed by uploading that file. Anything that is derived (counts, ages, gaps, day counts, portfolio roll-ups) recomputes automatically after the apply.

### 7.2 Flow
1. **Upload.** An editor drops one or more files. The Hub **detects the source by name pattern plus a structure check** (expected sheets and header columns), not by exact name, so newer dated files are accepted. Marissa's rule today is "keep the same file name"; dated names like `Assets Export 20261006.csv` must work. The original is stored in private bucket `salon-sources` and its SHA-256 recorded.
2. **Parse** on the server into a candidate dataset in the same shape the page uses.
3. **Three-way diff** for every row, using `base` = the row's `source_snapshot` (last import), `theirs` = the new import, `ours` = the current row:
   - `ours == base`: nobody edited it in the Hub, so take `theirs` (auto-accept, still listed).
   - `theirs == base`: the source didn't change, so keep `ours`.
   - both changed and they differ: **conflict**, which the reviewer must resolve.
   - A row in `theirs` with no match is an **add**. A row in `ours`/`base` missing from `theirs` is a **remove proposal**, shown but never applied automatically.
4. **Review screen**, in the dashboard's visual style: grouped by salon and tab; before and after side by side; accept all, accept per row, reject per row; conflicts highlighted and listed first; a summary such as "Lawrence: 3 changes, 1 conflict".
5. **Apply** the accepted changes in **one transaction**. Update `source_snapshot`, keep `origin`, write audit rows tagged with the batch id.
6. **Undo batch.** Restores the touched rows to their previous values. If rows were edited after the batch, list them and ask.
7. The page then shows the rebuilt data in the same look, with the provenance line on each tab ("Source: file, dated …") updated.

### 7.3 Matching rules (natural keys, never position)
Salon by code; room by room id, with unnumbered spaces matched by label plus nearest position; bed by serial, falling back to room plus model; HVAC unit by tag plus salon; lease by salon code; billback by salon plus description; document by file name.

### 7.4 Geometry tolerance
Geometry is not exactly reproducible (4.4). **Room x, y, w, h and fixture and door positions within 0.15 of the stored value count as unchanged.** Only larger moves appear in review.

### 7.5 Errors, never guesses
An unknown sheet, salon, bed model or lease location is a clear error that points to the relevant config table. A missing or renamed one of the 15 salon sheets is an error. The four ignored sheets are skipped silently by config. Wrong source type or wrong shape is refused. A re-upload of an unchanged file shows "0 changes".

### 7.6 Parser implementation
**Port the Python parser to TypeScript** (route handler on Node) rather than keep two runtimes. A feasibility check on the real workbook showed `exceljs` 4.4.0 parses it in under a second and reports the same merged-range counts as `openpyxl` (29 on `KS - LAW`, 70 on `MO - StJoe`) and exposes cell fill colours. Caveat: `openpyxl` reports fills on **empty** cells, so the port must visit empty cells too (`includeEmpty`).

**Guard it with a golden parity test:** run Marissa's Python pipeline and the TypeScript parser on the same five files, and require identical output for every salon (geometry within 0.15). If fills cannot be matched on some sheet, fall back to running the existing Python as a Vercel Python function. Keep the port faithful first, and improve later.

Files up to 25 MB go **straight to Storage**, then are parsed from Storage. Parsing runs with an appropriate `maxDuration` and shows progress.

---

## 8. Feature 2: the Edit button (every individual detail)

### 8.1 Behaviour
- Editors see an **Edit** toggle in the page header. In edit mode every editable detail shows a small pencil. Pressing it opens inline fields in the same style, with **Save** and **Cancel**. Viewers see no edit controls at all.
- Validation before saving, with errors beside the field. After saving: "Last edited by Name, date".
- **Edited-in-Hub badge** on any value whose current content differs from its imported value, with a **Revert to source value** action (from `source_snapshot`).
- Each tab's provenance line keeps "Source: file, dated X" and adds "N values edited in the Hub, last by Name, date".
- Optimistic concurrency: a stale version shows "Someone else changed this. Review and retry."
- After a save, the dataset refreshes so every viewer sees it on next load. Use the framework's current cache-revalidation mechanism (check the Next 16 docs).
- The "Read-only view of Marissa's page" banner becomes "Last updated by Name on date".

### 8.2 Editable details by tab

| Tab | Editable (add, edit, remove where it makes sense) | Not editable |
|---|---|---|
| Header / Overview | Phone, address, sq ft, sheet date, brand code, TV counter, TV lobby, TV note | Overview cards and Quick facts (calculated) |
| Floor Plan | Room id, label, level, inactive and stand-up flags, dimensions text, map label, **geometry as numeric x, y, w, h**; add and remove rooms; fixtures (type, position, inside flag); doors (label, position, size); legend items | Drag-to-move on the canvas is **v2** |
| Equipment | Beds in a room: model (from the model list), serial, session time, variant, notes, installed and manufactured dates; move a bed to another room; removed or stored beds; removed-beds note | Equipment mix table (calculated) |
| Dimensions | Per-room dimensions | |
| Safety & Systems | Fixtures, doors, legend, fixture counts, TVs | |
| HVAC | Add, edit, retire units (tag, make, model, tons, style, serial, type, duct, fuel, location, installed, manufactured, retired and date, notes) | Age and service status (calculated) |
| Data Gaps | **Manual gap notes** only (the hand-written extras, add and edit) | Computed gaps. They disappear when the underlying value is fixed. |
| Lease | Landlord and property manager, dates, options, notice deadline, status, required action, owner, CAM, HVAC lease terms, **gaps and risks** text, service frequency, tonnage minimum; lease actions; billbacks; "who pays" summary | Day counts (calculated) |
| Documents | Section 9 | |
| Portfolio tabs | **Bed Models & Lamps**: admin-editable model and lamp library | All Salons, Leases, HVAC, All Data Gaps are roll-ups |

### 8.3 Discrepancies ("23 items awaiting confirmation")
Editors get explicit, logged actions per item: **Confirm newer value**, **Keep original**, **Mark disputed**, each with a required note. Editing a record that has an open discrepancy prompts "resolve this item too?". Both original values are always retained. Nothing resolves automatically.

### 8.4 Gaps rules
Move the gap rules (4.6) into a shared TypeScript module `src/lib/salon/gaps.ts`, used by the page and by the importer. **Parity test:** for the published baseline data, the computed gaps must equal Marissa's stored gaps (47 in total), including the hand-written extras supplied by `manual_gap_notes`.

### 8.5 History and restore (decided by Pauline, Oct 29: history, never override)

The old files are history. Edits in the Hub must never destroy anything, and people must be able to go back to earlier data.

1. **Nothing is ever lost.**
   - Every save already writes a before and after copy to `app.audit_log`. That log becomes **append-only**: a trigger refuses UPDATE and DELETE on it for every role, including the service role. It is never purged.
   - Deleting a record also keeps its full before-image in the log, so it can be brought back with the same id.
   - The value imported from Marissa's files is kept as `source_snapshot` and is never overwritten by an edit.
2. **History view.** A **History** button next to each editable record and field (editors and admins; viewers see only "Last edited by"). It lists, newest first: who (display name), when, the field, the old value and the new value, and where the change came from (edit in the Hub, upload batch, restore).
3. **Restore.** Next to each history entry an editor can press **Restore this value** (or **Restore this record** for a deleted one), and **Revert to source value** (the imported original) on any edited field.
   - A restore is a **new edit**, not an undo of the log: it goes through the same RPC rules (role, expected version, validation), bumps the version, and adds its own history entry marked as a restore. History only grows.
   - If the value was changed by someone else since, the normal conflict message applies.
   - Restoring a deleted record re-inserts it with its original id and position.
4. **Imports as history.** Every uploaded source file is kept in private storage with its hash and who uploaded it (Phase 4), and every import batch can be undone (Phase 4). Restoring across a batch is just a series of restores.
5. **Access.** The log table stays readable by `hub_admin` only. Editors read history through a security-definer function (`salon_history(table, row_id)`) that returns only display names, never emails, and only rows the caller can already see.
6. **Tests.** An edit then a restore returns the old value with version +2 and two history entries; restoring after someone else edited conflicts; a deleted record restores with the same id; UPDATE or DELETE on the log is refused even for service_role; a viewer and a no-role user cannot call the history function.

---

## 9. Documents and environments

### 9.1 Documents
- Private bucket `salon-documents`. Path `{salon_code}/{category}/{uuid}-{file_name}`. Categories: Permit, Inspection, Insurance, Equipment, Floorplan, Lease.
- PDF, PNG, JPG, DOCX up to 25 MB, enforced on the bucket **and** in the browser. Viewers open files through **short-lived signed URLs**. Editors upload and soft-delete (kept 30 days). No public links.
- **Documents tab** lists files per salon in the existing style with inline preview. **Lease tab:** names already stored in `lease_documents` become real links when a file with that name is uploaded. Each name shows **On file** or **Missing**.
- **One-time bulk upload of the 65 lease PDFs** (they currently live in `Desktop\Claude\Leases`, outside the package): drag a folder, files are matched to a salon by the stored names, and unmatched files go to a "needs a salon" list instead of being guessed.
- **Floor Plan tab:** an uploaded floorplan appears as a **Reference plan** beside the generated plan. It does not replace it.

### 9.2 Environments and safety
- **Previews must not write to the production database.** Use a separate Supabase project (or branch) for the `preview` branch, with its own URL and key set only on Vercel's Preview environment.
- Production still deploys only by a deliberate redeploy of `main` (see `vercel.json`).
- **The current Supabase project is in Mumbai.** The team is in the US, and the other projects are `us-east-1`. It is empty, so **recreate it in `us-east-1` before loading anything** (decision Q2 in section 12).
- Hub-specific env names only: `LEADERSHIP_HUB_SUPABASE_URL`, `LEADERSHIP_HUB_SUPABASE_PUBLISHABLE_KEY`, `SALON_DATA_SOURCE=supabase`. Never put the service-role key in Vercel or client code.
- Retire the shared-password and encrypted-file path in production once Supabase is live. Keep it as a rollback only.
- Back up or export before the first production load. All migrations are forward-only and tested with `local_db.py` first.

---

## 10. Sign-in and permissions (prerequisite for everything)

No editing is safe without identity, and there is no sign-in yet. Build it first.

- **Sign-in inside the Hub:** Supabase Auth, email and password, **invite-only** (no public sign-up), `@supabase/ssr` cookies, a `/login` page, logout, and session refresh in the framework's request-interception file (check the Next 16 docs for its current name and rules). The server client must be able to **set** cookies this time. Gate every page except `/login`. A signed-in user with no role sees a clear "no access" page.
- **Roles:** reuse `hub_admin` (implies everything), `salon_viewer`, `salon_editor`. Starting grants: Maddie, Marissa, Kurt as `hub_admin`; Corey as `salon_viewer`. Roles support `expires_at` already.
- **Who may do what:** viewers read. `salon_editor` and `hub_admin` use the Edit button and upload and apply imports. Only `hub_admin` edits config tables and the model library, reads the audit log, and force-runs the baseline loader.
- **Admin page `/admin/access` (later phase):** invite a user and grant or revoke roles with an optional expiry, so nobody needs GitHub or Claude for access changes.

---

## 11. Phases (one per session; commit between phases; each ships to the `preview` branch)

| Phase | Deliverable | Done when |
|---|---|---|
| **0** Decisions | Section 12 answered; Supabase region decided; second environment for previews created. | Recorded. |
| **1** Foundation | Sign-in and roles (section 10). Apply migrations. Section 6 changes (ids, metadata, config tables, audit, RPC skeleton, safe `load_dataset`). Load the **published baseline** (`make_dataset.py` path). Seed hard-coded content (4.5). Add `gaps.ts`. | Signed-in viewer sees the page from Supabase; parity test green; computed gaps equal Marissa's 47; unauthenticated and no-role users are blocked. |
| **2** Edit button | Edit mode and the pattern in 8.1 (**with History and Restore from 8.5 built right after the first tabs, before the rest**), delivered **HVAC tab first**, then header and TVs, Equipment, Floor Plan and geometry fields, Safety, Lease, Dimensions, manual gap notes, discrepancy actions, Bed Models. Revert-to-source. | Each tab: edit, reload, a second user sees it, conflict message works, audit row written. |
| **3** Documents | Section 9.1 including the 65-PDF bulk upload and On file or Missing. | Upload on one device, open on another through a signed link. |
| **4** Upload to rebuild | Section 7: staging tables, parser port with golden parity test, three-way diff, review screen, apply, undo. **Order: Assets CSV, then Lease master and HVAC Quick Reference, then TV workbook, then the salon workbook.** | Unchanged re-upload shows 0 changes. A changed file shows exactly the right diff. A manual edit survives a later upload unless accepted. Undo restores. |
| **5** Admin and polish | `/admin/access`, audit viewer with restore, Bed Models and config editors, optional drag-to-move rooms. | Per acceptance in section 13. |

---

## 12. Open questions and the defaults to assume

The agent should proceed on the defaults and surface the question in the PR description.

| # | Question | Owner | Default |
|---|---|---|---|
| Q1 | ~~Upload to regenerate pages, or documents only?~~ **Resolved: upload rebuilds all details, with an Edit button, plus documents.** | Pauline | Done |
| Q2 | Recreate the Supabase project in `us-east-1`? | Pauline, Kurt | Yes, before loading data |
| ~~Q3~~ | ~~After go-live, is the Hub the master for rooms and equipment (workbook retired)?~~ **Resolved (Pauline, Oct 29): the Leadership Hub is the master. The app runs on Vercel and its data lives in Supabase. The old workbook and Marissa's artifact go stale and are not written back to.** Still open: which files keep arriving from other systems (assets export, lease master, TV sizes). | Pauline | Hub is master. Assets export and lease master keep arriving. Workbook upload stays available. |
| Q4 | Is a shareable **Export report** (standalone HTML or PDF) needed? | Maddie | Not in v1 |
| Q5 | Drag-to-move rooms on the canvas? | Marissa | v2. Numeric fields in v1. |
| Q6 | Who edits? Can Corey ever edit? | Maddie | Marissa, Maddie, Kurt edit. Corey views. |
| Q7 | Source for the scaffolded Electrical & Wiring and Vendors tabs? | Marissa | Not in v1 |
| Q8 | Who uploads the 65 lease PDFs and from where? | Marissa | Marissa, from `Desktop\Claude\Leases` |
| Q9 | Can an editor **acknowledge** a computed gap as known without fixing it? | Marissa | No, v2 |
| Q10 | The 23 open discrepancies: resolve before cutover? | Marissa | Resolve or schedule before go-live |

---

## 13. Test plan

**Automated (runs locally, no Claude usage):**
- Keep `e2e/salon-details-parity.spec.ts` green throughout.
- `local_db.py` additions: viewer cannot write; editor can; stale version rejected; audit row correct; expired role refused; `anon` blocked; `load_dataset()` guard blocks when edits exist; import apply is atomic; undo restores; **three-way merge cases** (unchanged, source-only change, edit-only change, both changed to different values); unchanged re-upload gives zero changes.
- **Golden parity:** the TypeScript parser equals Marissa's Python output for every salon, with geometry tolerance 0.15.
- **Gap rules:** a test per rule, and fixing a value removes its gap; computed baseline gaps equal Marissa's 47.
- Vitest: field validation, conflict messages, natural-key matching, source detection by name and structure, TV normalisation, discrepancy actions.
- Playwright: sign-in redirect, no-role page, editor edits an HVAC date and it survives reload, viewer has no Edit controls, upload then signed link opens, upload review accept, reject, undo.
- Extend `check_leaks.py` so no uploaded or real data appears in git, builds or logs.

**Manual acceptance (Marissa, Maddie, Pauline):**
1. Marissa edits an HVAC service date. Maddie sees it after a refresh.
2. Both edit the same field. One gets the conflict message.
3. Marissa fills in a blank serial. That salon's orange gap count drops by one.
4. Marissa resolves a discrepancy with a note. The banner count drops from 23 to 22.
5. Upload the five source files. The review screen shows only real differences (no geometry noise). Apply, then undo.
6. Edit a phone number in the Hub, then upload a workbook that has the old phone: it is **not** overwritten unless accepted.
7. Upload a lease PDF in the Lease tab and open it on another device.
8. A viewer sees no Edit button and cannot upload.
9. Pages look identical to the original dashboard.

---

## 14. Working rules for the agent

- Read `AGENTS.md` and the Next 16 docs in `node_modules/next/dist/docs/` first.
- Work **one phase per session**. Commit and push to `claude/beautiful-babbage-ounm9i` (or the branch you are given). **Do not open a pull request unless asked.**
- Run `npm run check` and the relevant e2e and `local_db.py` tests before each push. Reproduce a failure first, then fix it.
- Never commit real data, uploaded files, keys or the service-role key. Never use the Ask Sunny or Ask Bubbles Supabase projects. Only the Leadership Hub project, and only after the region decision.
- Applying a migration to the hosted project, loading data, or changing roles needs the user's explicit go-ahead.
- Keep changes minimal and match the existing code's style. Do not redesign the page.

---

## 15. Out of scope

- Ask Sunny and Ask Bubbles.
- The other Hub pages (L10, Business Plan, Org Chart, Leases page, Financials). See `EDITING_SPEC.md`.
- Automated feeds from other systems. Uploads are manual and reviewed.
- Public sign-up, SSO.
- Redesigning the Salon Details page.
