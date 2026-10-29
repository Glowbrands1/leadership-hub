# Salon Details: Edit and Upload Spec (v1)

Status: **plan only, no code written.**
Companion to [`EDITING_SPEC.md`](./EDITING_SPEC.md). That spec covers sign-in, roles, audit, environments and the other Hub pages. **This spec supersedes its Phase 2 and Phase 3 for Salon Details only.**
Sources: the Oct 21 meeting (Marissa and Maddie on Salon Details), the screenshot of the current page, **Marissa's "How the Salon Details page was built" write-up (Word document and README, Oct 21)**, and a read of `tools/salon-import/`, `supabase/migrations/` and `src/lib/salon/`.

> **AGENTS.md applies.** This is Next 16.4 with `cacheComponents` on. Read the matching guide in `node_modules/next/dist/docs/` before writing code (Server Actions, route handlers, caching and revalidation, request interception).

---

## 1. What Marissa and Maddie asked for

From the Oct 21 meeting:

- Salon Details is Marissa's "favourite artifact". It currently lives in Claude and Teams. The goal is to **build it into the Hub, and then the artifact goes away**.
- "The appropriate users will have access to **keep it updated**, so it will be removed from an artifact completely."
- "**Change as little as possible about it**, because we like the setup right now."
- Marissa's write-up says the page "replaces the SALON DETAILS spreadsheet as the reference for all 15 Sun Tan City salons". Her current update routine is: replace a source file, run the Python build, and send her the output to republish at the existing link. **The Hub removes that manual republish step.**
- She supplied a "how this was built" document and a ZIP of every file the build references.

So there are two capabilities, and the page must **look identical** to what the screenshot shows:

| | Capability | Meaning |
|---|---|---|
| **A** | **Edit in place** | Authorised people change any value on the page (a phone number, a room's equipment, an HVAC unit, a lease date) and everyone sees it. |
| **B** | **Upload to regenerate** | Authorised people upload the source files (Excel workbook, HVAC asset export, lease master) and the Hub **rebuilds the pages from them, in the same look as the report**, after a review step. |
| **C** | **Upload documents** | Permits, lease PDFs and floorplan files attach to a salon and open from the Documents and Lease tabs. |

> **Confirmed (Q1, Pauline, Oct 29):** "upload a file and make it look like the report" means **B**: upload the workbook and the Hub produces the pages in the dashboard's look. **C** (documents) is also kept. Both are in scope.

---

## 2. What is on the page today (from the screenshot)

- Left rail: **Portfolio · 15 salons**, grouped by state (Kansas, Missouri, Nebraska). Each salon shows its code and an orange count of open **data gaps**.
- Per-salon tabs: Overview, Floor Plan, Equipment, Dimensions, Safety & Systems, HVAC, Data Gaps, Lease, Documents. The code also has two more tabs flagged as hidden or "soon" (Electrical & Wiring, Vendors).
- Portfolio tabs: All Salons, Leases, HVAC, All Data Gaps, Bed Models & Lamps.
- Banner: *"Read-only view of Marissa's Salon Details page … Nothing here is edited or resolved automatically"* and **"23 items awaiting confirmation"**. This is the discrepancy register, where the live page and the source files disagree.
- Overview cards (Rooms, UV beds, Spray, Spa, Footprint) are **calculated** from the data. They are never typed in.

Anything calculated stays calculated. Only the underlying facts are editable.

---

## 3. What already exists (do not rebuild)

| Piece | State |
|---|---|
| React page (`src/app/salon/_details/*`, `src/lib/salon/calc.ts`) | Done. Pixel parity with Marissa's page is tested (`e2e/salon-details-parity.spec.ts`). **Keep it.** |
| Database schema (17 tables in the `salon` schema), `salon.build_dataset()`, `public.salon_dataset()` | Written and tested locally. **Not yet applied** to the hosted Leadership Hub project. Read-only. |
| Marissa's pipeline (`tools/salon-import/build/*.py`) | Python and `openpyxl`. Byte-identical to her ZIP. Reads five source files and writes `salons.json`. |
| `make_dataset.py` | One-time loader from her **published page** plus the ZIP baseline, with the discrepancy register. |
| Reader roles | `salon_viewer` reads. `salon_editor` exists but is reserved and grants nothing yet. |

---

## 4. Findings that shape the design

| # | Finding | Consequence |
|---|---|---|
| S1 | Tables are keyed by **position** (`salon_code, sort`), and room links use `room_id`, which is blank for unnumbered spaces. | Adding or removing a room or bed would shift every later row, and edits can't refer to a stable row. **Add a stable `id` (uuid) to every editable table** before any editing is built. |
| S2 | `salon.load_dataset()` **truncates everything** and reloads. | Fine for the first load, destructive after editing starts. Replace with the staged import in section 7. |
| S3 | Marissa's pipeline reads **Excel layout**, not just values: cell fill colour decides a bed's level, merged cells decide room size and position, and per-sheet column overrides exist (`MAPCOL_OVERRIDE`). | The workbook can't be read as a simple table. Any parser must read fills and merges, and must be tested against the Python output. |
| S4 | **Business rules are hard-coded in Python:** sheet-to-salon map, fill-to-level map, fixture codes, the bed model and lamp library (`MODELS` in `build.py`), the lease location-to-code map. | A new salon, new bed model or renamed lease location would need a developer. Move these to **database config tables** that admins can edit. |
| S5 | Her own ZIP is **stale**: rebuilding from it drops **47 room records** (41 spa labels, 6 equipment changes) that her published page has. | The published page, not the workbook, is the truth today. **The first load must come from the published page** (existing `make_dataset.py` path). Workbook upload is only used for later *changes*. |
| S6 | Five inputs exist: the SALON DETAILS workbook, TV sizes, the HVAC asset export (CSV), the Lease Portfolio Master, and the HVAC Quick Reference. Several come from other systems and refresh periodically. | Import must work **per source**, so refreshing the HVAC asset export doesn't touch rooms or leases. |
| S7 | Once the app is editable, a workbook that people also keep editing creates **two sources of truth**, which is the exact thing the team wants to remove. | Decide a cutover rule (Q2): after go-live the Hub is the master for room and equipment data, and the workbook is retired. Uploads remain for the sources that genuinely come from elsewhere (HVAC export, lease master). |
| S8a | The real August 31 workbook has **21 sheets**: `UV Beds`, `Beds` (about 195 rows of lamp specs, no merges), 15 salon floor-plan sheets (`KS - LAW`, `KS - MAN`, `KS - OP`, `KS - SHA`, `NE - GI`, `NE - KEARNEY`, `NE - L27`, `NE - L-O`, `NE - L-PL`, `NE - O-C`, `NE - O-M`, `NE - O-P`, `MO - LIB`, `MO - StJoe`, `MO-Wornall`), and four that must be ignored: `Crunch`, `KS - OLA` (**hidden**), `O-Q St (Closed)`, `OLD WORNALL!`. Sheet names are inconsistent (`MO-Wornall` has no spaces, `OLD WORNALL!` has punctuation). | Config stores sheet name to salon code and an explicit **ignore list** that includes **all four** (the write-up names only Olathe and Crunch). Match names exactly, and show a clear error if one of the 15 is renamed or missing. |
| S15 | **Checked with the real files (Oct 29).** The uploaded `build.py`, `build_lease.py`, `dump_leases.py`, `parse.py`, `run_build.py` and `template.html` are byte-identical to the copies in this repo. Rebuilding from the five uploaded sources with Marissa's own scripts reproduces the uploaded `salons.json` **exactly for models, leases, actions, billbacks and lease meta**. It differs only in **floor-plan geometry: 36 of 387 rooms (10 salons) with an x or y off by exactly 0.1, plus 4 salons' fixtures and 1 salon's doors**. The uploaded `salon-details.html` embeds the same data as the uploaded `salons.json` (15 salons, 387 rooms, 49 HVAC units, 47 gaps, 240 fixtures, 33 doors, 30 bed models, 15 leases, 21 actions, 6 billbacks). | Geometry is **not bit-for-bit reproducible** from the workbook: the published data carries small nudges (or the library's rounding differs). So (1) the golden parity test compares geometry **with a tolerance of 0.15** and everything else exactly; (2) the import diff treats geometry within that tolerance as **unchanged**, otherwise every upload would show 36 meaningless "changes"; (3) the first load still comes from the published data (S5). |
| S8 | The screenshot shows **15 salons**, and her parser lists **17** sheets. The write-up confirms **Olathe (closed) and the 2020 Crunch tab are left out on purpose.** | Scope is 15 salons. Record Olathe and Crunch as **explicitly excluded sheets** in config, so the importer ignores them deliberately instead of silently. |
| S9 | **Data Gaps are not typed in. The build computes them** by cross-checking the sources: a mapped room with no bed, a bed for a room that isn't drawn, a blank serial, a missing dimension, a declared count ("4ea") that doesn't match the rooms listed, empty or inactive rooms, a sheet with a stale date, emergency lights in the legend but not on the map, an HVAC unit with no make or serial. The orange count in the sidebar is that list. "Fix the source, rebuild, and the gap disappears." | In the Hub, gaps must be **computed live from the current data** by the same rules, so that fixing a value removes its gap. They are **not** an editable list. The stored gap text from the import is kept only as the parity baseline. |
| S10 | The **Lease tab's numbered "gaps and risks"** are different: they come from the Lease Portfolio Master (HVAC lease gaps). | These are stored text and **are** editable. Do not confuse them with the computed Data Gaps tab. |
| S11 | The **65 lease PDFs** (`Desktop\Claude\Leases`) are **not** in the package. The page doesn't read them: it reads the Lease Portfolio Master built from them. The Documents tab only lists their file names. | The PDFs need a one-time **bulk upload** and name matching (section 8). The Lease tab's data does not depend on them. |
| S12 | A **short list of hand-typed corrections** lives in `build.py`: which sheet columns hold each salon's map, and the lease tonnage minimums for Lincoln 27th, Lawrence and Pacific. | These become editable config and fields (`salon.source_sheets`, `salon.lease_min_tons`), not code. |
| S13 | **Every tab says which source file it came from and the file's date.** "To keep the page honest." | Keep this on every tab. After an edit it also shows how many values were changed in the app and by whom (section 6). |
| S14 | Marissa's rule for refreshing is: "replace a file in `sources/` keeping the same file name." The files carry dates in their names (`SALON DETAILS (August 31, 2026).xlsx`, `Assets Export 20261006.csv`). | The importer identifies a source by **name pattern plus a structure check** (expected sheets and headers), not by exact name, so a newer dated file is accepted. |

---

## 5. Data model changes (one migration set, forward-only)

1. **Stable ids.** Add `id uuid primary key default gen_random_uuid()` to rooms, room equipment, HVAC units, removed beds, fixtures, doors, legend items, data gaps, lease documents, lease actions and billbacks. Keep `sort` as a display order only. Re-point foreign keys (discrepancy links, equipment to room) at ids.
2. **Row metadata** on every editable table: `version int not null default 1`, `origin text check (origin in ('import','manual'))`, `updated_by uuid`, `updated_at timestamptz`.
3. **Audit** (shared with `EDITING_SPEC.md`): a trigger on every editable table writes `app.audit_log`.
4. **Config tables** replacing the hard-coded Python maps: `salon.source_sheets` (sheet name, salon code, column override), `salon.fill_levels` (colour, level), `salon.fixture_codes`, `salon.lease_location_map`. `salon.equipment_models` already exists and becomes admin-editable.
5. **Import staging:**
   - `salon.import_batches` (id, source kind, file name, sha256, uploaded_by, status: `staged | applied | rejected | undone`, counts).
   - `salon.import_changes` (batch id, table, row key, `kind: add | change | remove`, before, after, `status: pending | accepted | rejected | conflict`).
6. **Documents:** `salon.documents (id, salon_code, category, file_name, storage_path, size, mime, uploaded_by, uploaded_at, deleted_at)`. `lease_documents` links to it, matched by file name to the names already stored.
7. **Computed gaps:** the nine gap rules from S9 move into a shared TypeScript module (`src/lib/salon/gaps.ts`) used by both the page and the importer. The stored `salon.data_gaps` rows remain as the baseline snapshot only. A parity test requires the computed result to equal Marissa's stored gaps for the baseline data.
8. **Discrepancy workflow:** `salon.discrepancies` gains `resolved_by`, `resolved_at`, `resolution_note`, and its status set gains `confirmed` and `resolved`. Both original values are always kept.
9. **Write functions:** `salon.update_*` RPCs checking `salon_editor` or `hub_admin`, using `where version = expected`, bumping `version`, and returning the new row. No write grants for browser roles.

---

## 6. Capability A: edit in place

**Pattern, repeated for every field:** an **Edit** control appears only for editors, on the same page and in the same style. It opens inline fields, **Save** or **Cancel**, validation, then "Last edited by X · time". A version conflict says "Someone else changed this. Review and retry."

| Tab | Editable | Notes |
|---|---|---|
| Overview / header | Phone, address, sq ft, sheet date, TV sizes and notes | Overview cards and "Quick facts" stay calculated. |
| Floor Plan | Room label, level, inactive and stand-up flags, dimensions text, map label | **Geometry (x, y, w, h) is import-only in v1.** A drag editor is v2 (Q5). |
| Equipment | Add, edit, move or remove a bed in a room: model (from the model list), serial, session time, variant, notes, install and manufacture dates. Removed or stored beds list. | Removing a bed asks for a reason, which goes in the audit log. |
| Dimensions | Room dimensions | |
| Safety & Systems | Fixtures (exit sign, extinguisher …), doors, legend, fixture counts | |
| HVAC | Add, edit, retire units (tag, make, model, tons, serial, fuel, install and manufacture dates, notes) | Age and service status recompute as today. |
| Data Gaps | **Not editable.** Computed live from the data (S9). | You fix the underlying value (a serial, a dimension, a room's bed) and the gap and the orange sidebar count disappear. Optional v2: let an editor **acknowledge** a gap with a note so it is shown as known rather than hidden. |
| Lease | Landlord, dates, options, notice deadline, status, required action, owner, CAM, HVAC lease terms, **numbered gaps and risks**; lease actions and billbacks; tonnage minimums | Day counts on notice dates stay live. |
| Documents | Section 8 | |
| Portfolio tabs | **Derived, not editable** | Except **Bed Models & Lamps**, which is admin-editable. |

**Provenance line (S13).** Each tab keeps its "Source: file, dated X" line. When values on that tab have been edited in the app, it adds "N values edited in the Hub · last by Name, date".

**Discrepancies ("23 items awaiting confirmation").** The banner today says "nothing is resolved automatically", which stays true. Editors get explicit actions per item: *Confirm newer value*, *Keep original*, *Mark disputed*, each with a required note and a log entry. Editing a record that has an open discrepancy prompts "resolve this item too?". The banner wording changes from "Read-only view" to a neutral line such as "Last updated by X on date".

---

## 7. Capability B: upload source files and regenerate

### 7.1 Flow

1. **Upload** (editors): choose the source type (Salon workbook, HVAC asset export, Lease master, TV sizes, HVAC Quick Reference) and the file. The original is stored in a private bucket `salon-sources` and its SHA-256 is recorded.
2. **Parse** on the server into a *candidate* dataset in the same shape the page uses.
3. **Diff** against the current database, producing `import_changes`: added, changed and removed rows.
4. **Review screen**, in the same visual style as the report:
   - grouped by salon and tab, with before and after side by side;
   - accept all, or accept and reject per row;
   - **conflicts** highlighted: any row with `origin = 'manual'` or a change newer than the last import is *never* overwritten unless explicitly accepted;
   - a summary such as "Lawrence: 3 changes, 1 conflict".
5. **Apply** the accepted changes in **one transaction**. The audit log records the batch.
6. **Undo batch**: restores the previous values of every row touched, unless later manual edits exist (then it lists them and asks).
7. The page is refreshed from the database, so it looks exactly like the report.

Nothing is ever truncated and re-created.

### 7.2 Parser: where it runs

| Option | Pros | Cons |
|---|---|---|
| **A. Port to TypeScript** (route handler on Node, `exceljs` or similar, which reads fills and merges) | One language and one deploy. Testable with Vitest. | About 600 lines of Python to port (`parse.py`, `build.py`, `build_lease.py`, `dump_leases.py`). |
| B. Keep Python as a Vercel Python function | No port. | Two runtimes. Python also has to read the same private files. |
| C. Supabase Edge Function (Deno) | Close to the data. | Excel libraries and execution limits are riskier. |

**Recommendation: A**, guarded by a **golden-file parity test**: run the Python pipeline and the TypeScript parser on the same input files and require identical output for every salon after canonical ordering. Marissa's ZIP already contains the outputs to use as the oracle.

**Feasibility check done (Oct 29, on the real August 31 workbook, in a scratch folder, no app code):** `exceljs` 4.4.0 reads the workbook in under a second and reports the **same merged-range counts** as `openpyxl` on the sheets tried (29 on KS - LAW, 70 on MO - StJoe, 0 on Beds) and exposes cell fill colours. One caution: `openpyxl` reports fills on **empty** cells, and `exceljs` only does so if the cell is visited with `includeEmpty` on, so the port must iterate empty cells too. The golden parity test is what proves the fills match. If parity fails on some sheet, option B is the fallback.

### 7.3 Rules

- **Match rows by natural key, not position:** salon by code; room by room id (unnumbered spaces by label plus position); bed by serial number; HVAC unit by tag; lease by salon code; document by file name.
- **An unknown sheet, salon or bed model is an error with a clear message**, not a guess. It points the admin to the config tables in section 5.
- **Geometry tolerance:** room x, y, w, h and fixture and door positions within 0.15 of the stored value count as unchanged (S15). Only larger moves appear in the review screen.
- **Excluded sheets** (Olathe, Crunch) are listed in config and ignored on purpose. Any *other* unknown sheet is an error.
- **Hash and shape checks** like `make_dataset.py`'s: refuse files that are the wrong source type or have missing sheets.
- **Large files:** Excel up to 25 MB. Upload straight to Storage, then parse from Storage. Do not push the file through a Vercel request body. Run the parse in a function with an appropriate `maxDuration`, and show progress.
- **First load is not an upload.** It uses the published-page path (S5).

---

## 8. Capability C: documents and floorplan files

- Private bucket `salon-documents`. Path: `{salon_code}/{category}/{uuid}-{file_name}`. Categories follow the page: Permit, Inspection, Insurance, Equipment, Floorplan, Lease.
- Accept PDF, PNG, JPG and DOCX, up to 25 MB, enforced on the bucket **and** in the browser.
- Access: `salon_viewer` opens via **short-lived signed URLs**; `salon_editor` uploads and soft-deletes. No public links.
- **Documents tab:** list per salon in the existing style, with inline preview for PDFs and images.
- **Lease tab:** the document names already stored in `lease_documents` become real links when a file with the same name is uploaded.
- **Floor Plan tab:** an uploaded floorplan appears as a **"Reference plan"** beside the generated plan. It does not replace the generated plan.
- **One-time bulk upload of the 65 lease PDFs** (S11): drag a folder, and each file is matched to a salon through the file names already stored in `lease_docs.json` / `salon.lease_documents`. Unmatched files go to a "needs a salon" list instead of being guessed. The Documents tab then shows each name as **On file** (linked) or **Missing** (name known, no upload yet).
- Soft delete (kept 30 days) so a mistake is recoverable.

---

## 9. Optional: "Export report"

If people still need to share a salon page outside the Hub the way the artifact was shared (Marissa publishes a link to Dan today), add an admin-only **Export** that renders a standalone, dated HTML or PDF of one salon or the portfolio. This contains confidential data, so it is admin-only, logged, and **optional for v1** (Q4).

---

## 10. Phases

Sign-in, roles, audit log and per-environment databases come from `EDITING_SPEC.md` Phase 1 and are a **prerequisite** for everything below.

| Phase | Deliverable | Done when |
|---|---|---|
| S0 | Answers to section 11. Marissa resolves or schedules the 23 open items and confirms the salon list. | Decisions recorded. |
| S1 | Apply migrations and add stable ids, metadata, config tables and the write RPC skeleton. Load the **published page** data as the baseline. Move the gap rules into `gaps.ts`. | Page reads from Supabase, matches `e2e` parity tests, and computed gaps equal Marissa's. |
| S2 | Edit in place, **HVAC tab first** (simplest, highest value), then header, Data Gaps, Equipment, Safety, Lease, Dimensions, Floor Plan labels, discrepancy actions. | Each tab: edit, reload, another user sees it, conflict message works. |
| S3 | Documents and floorplan uploads, including the 65-PDF bulk upload. | Upload on one device, open on another via signed link. Documents tab shows On file or Missing correctly. |
| S4 | Upload and regenerate: port the parser, golden parity test, staging tables, review screen, apply and undo. Start with the **HVAC asset export and Lease master** (they refresh from other systems), then the salon workbook. | Re-uploading an unchanged file shows "0 changes". A changed file shows exactly the right diff. |
| S5 | Optional Export, and a geometry editor if wanted. | Per Q4 and Q5. |

Work one phase per session and commit between phases. See `EDITING_SPEC.md` section 10 on Claude usage.

---

## 11. Test plan

**Automated (no Claude usage needed):**
- Existing `e2e/salon-details-parity.spec.ts` stays green at every phase. It is the "looks like Marissa's report" guarantee.
- `local_db.py` additions: viewer cannot write; editor can; stale version rejected; audit row correct; import apply is atomic; undo restores; manual edits survive a re-import; unchanged re-import yields zero changes.
- Gap rules: each of the nine rules has a test case, and changing the underlying value removes the gap.
- Golden parity: TypeScript parser output equals the Python pipeline output for every sheet.
- Vitest: field validation, conflict messages, natural-key matching, discrepancy actions.
- `check_leaks.py` extended: no uploaded or real data in git, builds or logs.

**Manual acceptance (Marissa, Maddie):**
1. Marissa edits an HVAC service date. Maddie sees it after a refresh.
2. Both edit the same field. One gets the conflict message.
3. Marissa resolves a discrepancy with a note, and the banner count drops from 23 to 22.
3b. Marissa fills in a blank serial and the salon's orange Data Gaps count drops by one.
4. Upload a lease PDF in the Lease tab. Open it on another device.
5. Upload the HVAC export. The review screen shows only HVAC changes. Apply, then undo.
6. A person without the editor role sees no Edit controls and cannot upload.

---

## 12. Open questions

| # | Question | Who | Default if unanswered |
|---|---|---|---|
| ~~Q1~~ | ~~Upload to regenerate pages, or documents only?~~ **Resolved: upload to regenerate (B), plus documents (C).** | Pauline | Done |
| Q2 | After go-live, is the **Hub the master** for rooms and equipment, with the Excel workbook retired? | Marissa | Yes |
| Q3 | Which sources will keep refreshing from other systems (HVAC asset export, lease master, TV sizes)? How often? | Marissa, Kurt | HVAC export and lease master only |
| Q4 | Is a shareable **Export report** needed in v1? | Maddie | No |
| Q5 | Do people need to **move or resize rooms** on the floor plan in the app, or is that import-only? | Marissa | Import-only in v1 |
| Q7 | Who may edit and who may only view? Can Maddie edit, or only Marissa? | Maddie | Marissa, Maddie, Kurt edit |
| Q8 | The two scaffolded tabs (Electrical & Wiring, Vendors) are "waiting on a source". Is there a source yet? If so, what is it? | Marissa | Not in v1 |
| Q9 | Where do the 65 lease PDFs live today and who uploads them? | Marissa | She uploads from `Desktop\Claude\Leases` |
| Q10 | Should an editor be able to **acknowledge** a computed gap (known and accepted) without fixing it? | Marissa | No, v2 |

Resolved by Marissa's write-up: the scope is the **15** salons (Olathe and Crunch are excluded on purpose).

---

## 13. Out of scope

- Ask Sunny and Ask Bubbles.
- Automated feeds from other systems into the Hub. Uploads are manual and reviewed.
- Financials and the non-Salon pages (see `EDITING_SPEC.md`).
- Redesigning the page. Parity is a requirement.
