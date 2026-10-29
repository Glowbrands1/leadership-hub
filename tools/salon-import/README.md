# Salon Details import tools

Marissa's Salon Details pipeline, preserved unchanged, plus the Hub steps that turn its output and her published page into the private dataset behind `/salon` (when `SALON_V2` is on).

**Confidential data never goes in git.** Only the scripts in this folder are committed. Everything that holds real salon, equipment or lease data is git-ignored:

- `data/private/` (repo root): the dataset the page reads, the discrepancy register, Marissa's originals and the working docs.
- `sources/`, `output/` and the pipeline's generated files here, where her scripts expect them.

These ignored files exist only where they were placed. A cloud workspace loses them when it ends, so keep the master copy in company storage (for example the private bundle produced during Phase A) and copy it back into place to rebuild.

## Layout

| Path | What | In git? |
|---|---|---|
| `build/run_build.py`, `parse.py`, `dump_leases.py`, `build_lease.py`, `build.py`, `template.html` | Marissa's pipeline, **byte-identical to the ZIP** (Oct 21, 2026) | Yes |
| `build/lease_docs.json` | Lease PDF filenames the pipeline reads | No |
| `sources/` | The five source files (SALON DETAILS workbook, TV sizes, asset export, Lease Portfolio Master, HVAC Quick Reference) | No |
| `output/` | The pipeline's own `salons.json` and `salon-details.html` | No |
| `data/private/salon-import/originals/` | The ZIP, the build write-up (docx), and Marissa's published page `STC_Salon_Details.html` (identical to her live artifact) | No |
| `data/private/salon-import/discrepancies.json` | The discrepancy register: known differences between the live page and the ZIP, plus stale or unconfirmed lease items. **Nothing in it is applied automatically.** | No |
| `data/private/docs/` | Audit, source discrepancy report, questions for Marissa, migration plan, Phase A report | No |
| `data/private/salon-details.json` | The dataset the page reads (built by `make_dataset.py`) | No |
| `make_dataset.py` | Builds `data/private/salon-details.json` | Yes |
| `reconcile.py` | Reconciliation report (counts, duplicates, register coverage) | Yes |
| `check_leaks.py` | Confirms neither build output nor any file git would commit contains real data | Yes |
| `encrypt-dataset.mjs` | Encrypts `data/private/salon-details.json` into `src/lib/salon/salon-dataset.enc.json` with the public key `salon-data-public-key.txt` (it cannot decrypt) | Yes |
| `salon-data-public-key.txt` | Public half of the Salon Details key pair; safe to commit | Yes |
| `make_sample.py` | Writes the fictional sample set `src/lib/salon/sample-dataset.json` (no company data) | Yes |
| `parse_sources.py` | Rebuilds the dataset straight from the source files (Phase 4a), and compares it with an existing dataset | Yes |
| `tests/` | Synthetic source generator and tests for `parse_sources.py` (fictional data only) | Yes |
| `local_db.py` | Tests the Supabase migrations and the import on a local Postgres: exact round trip, counts, discrepancies, access rules (see `supabase/README.md`) | Yes |

## Rebuild Marissa's page (unchanged)

```bash
cd tools/salon-import/build && python3 run_build.py   # needs openpyxl; writes ../output/
```

Note: the ZIP's scripts and sources predate her published page. Rebuilding from them **drops 47 room records** (41 spa labels and 6 equipment changes). That's why the Hub reads her published page and keeps the ZIP values as the baseline. See the source discrepancy report in `data/private/docs/salon-details/`.

## Rebuild from the source files (parse_sources.py)

A faithful, importable port of her pipeline. It reads the source files from one folder, recognised by their structure (sheets, CSV header), not their names, so newer dated files work. Her hard-coded tables (bed models and lamps, TV sizes, notes, tonnage minimums, sheet and location maps) are read from `build/*.py` at run time; `--config file.json` overrides any of them.

```bash
# folder holds: salon workbook, assets export CSV, Lease Portfolio Master, HVAC Quick Reference, lease_docs.json (TV workbook optional)
python3 -I tools/salon-import/parse_sources.py --sources <folder> --out <dataset.json>
python3 -I tools/salon-import/parse_sources.py --sources <folder> --diff-against <old.json> --report <diff.json>
python3 -I tools/salon-import/parse_sources.py --sources <folder> --run-report <run.json>   # what was read, skipped, unmatched, counted
python3 -I -m unittest discover -s tools/salon-import/tests     # golden + rule tests, no real data needed
```

- Output is byte-identical to her `build.py`'s `salons.json` for the same inputs. The golden test proves it on synthetic sources by running her unmodified scripts beside the port.
- The diff matches rows by natural keys (salon code, room id or label plus nearest position, bed serial, HVAC tag, billback store plus item, action number). Geometry moves within 0.15 px count as unchanged. Hub-only fields (`HUB`, `baseline`, `baselineGaps`) are not compared.
- Unknown sheets, models, locations and unassigned documents are warnings, as in her build; `--strict` makes them errors. A missing salon sheet or source file is always an error.
- The run report (also inside the diff report as `run`) lists the sources used, ignored and skipped sheets, unknown sheets, unmapped models and locations, unassigned documents and counts per salon. The diff report adds `geometryMoves`: rooms, fixtures and doors that moved by more than the tolerance.
- The TV sizes workbook is only checked, not used: differences from her typed TV table are reported (`tvDifferences`). Using it as the source is Phase 4b.
- Keep real source files and outputs outside the repository (for example under `data/private/`).

## Upload function: api/salon_parse.py (Phase 4d prototype)

A Vercel Python Function that runs `parse_sources.py` on files uploaded to Supabase Storage. The browser uploads the files straight to the private bucket (`salon-sources`, 25 MB per file), then calls:

```
POST /api/salon_parse
Authorization: Bearer <the signed-in person's Supabase access token>
{"files": [{"bucket": "salon-sources", "path": "<object path>"}, ...]}
```

Order of checks: a well-formed Bearer token (else 401 at once), a strict JSON body (`files` only; each item exactly `bucket` and `path`; at most 8 paths of 1 to 5 segments of letters, digits, space and `. , ( ) & ' + - _`), then the caller's role with Supabase; nothing is downloaded or parsed before that passes. POST only (every other method is 405), no CORS headers, a 45 s budget for downloads plus parsing (504 after it) and a 25 MB cap per file (checked from the header and while streaming).

The function checks the caller's roles with that token (`public.hub_my_roles`, `hub_admin` required), downloads each file with the same token (Storage policies apply; there is no service key anywhere), rebuilds the dataset and returns `{"ok": true, "dataset": ..., "run": ...}`. Every failure is `{"ok": false, "error": "<code>", "message": "<plain words>"}` with no stack trace. Logs hold event names, counts, sizes and timings only. Local run: `python3 api/salon_parse.py --serve 8787`. Tests: `tests/test_salon_parse_function.py` (fake Supabase over HTTP).

Feasibility (October 2026):

| Limit | Vercel | This function |
|---|---|---|
| Bundle | 500 MB for Python | openpyxl 2.9 MB + et_xmlfile 0.1 MB + parser and her scripts 0.1 MB; `excludeFiles` keeps node_modules, src, data and tests out |
| Request body | 4.5 MB | File paths only (under 64 KB); files never pass through Vercel |
| Response body | 4.5 MB | Synthetic dataset 104 KB; the real one is expected well under 1 MB. Over 4.4 MB is refused with a clear error |
| Duration | 60 s is allowed on every plan | `maxDuration: 60` in vercel.json. Real files parse in 2.7 s locally; openpyxl import 0.3 s; add cold start and downloads from Supabase (Mumbai) to the function's region |
| Memory | 1 GB or more | Synthetic run peaks at 50 MB |

Needed before a preview test: the private bucket `salon-sources` with a read policy for `hub_admin` (a migration, not included here), the two `LEADERSHIP_HUB_SUPABASE_*` variables on the Preview environment, and a way past Vercel Deployment Protection (signed-in browser or a protection-bypass header), which is on for every deployment except custom domains.

## Build the Hub dataset

```bash
python3 -I tools/salon-import/make_dataset.py   # → data/private/salon-details.json
python3 -I tools/salon-import/reconcile.py      # must end "Result: PASS"
```

`make_dataset.py`:
- takes the **displayed values** from `data/private/salon-import/originals/STC_Salon_Details.html`;
- takes the **baseline** from the ZIP's `output/salons.json`, read straight from the ZIP so a re-run of the pipeline can't change it;
- checks both files' hashes and the expected 47 / 41 / 6 difference counts against `discrepancies.json`, and stops if anything is unexpected;
- attaches the ZIP version of each differing room as `baseline`, so the page can show both values;
- attaches the discrepancy register.

## Run the Hub with real data locally

```bash
npm run build:salon-v2                                          # SALON_V2=on build in .next-salon-v2
NEXT_DIST_DIR=.next-salon-v2 SALON_V2=on npm run start -- -p 3201
npm run test:e2e:salon                                          # parity, functional and phone tests
python3 -I tools/salon-import/check_leaks.py                    # builds and committable files must contain no real data
```

The dataset is read at request time and is never bundled. On Vercel Production, real data is refused until sign-in exists (`src/lib/salon/access.ts`). On any deployment without the private file, the page says the data isn't available.

## Database (Supabase)

The same dataset can be served from the Leadership Hub database instead of the private file (`SALON_DATA_SOURCE=supabase`). Migrations, the access model and the deployment steps are in [`supabase/README.md`](../../supabase/README.md). Test them locally with:

```bash
python3 -I tools/salon-import/local_db.py check   # must end "Result: PASS"
```

## Publish on Vercel (until the database and Login Center exist)

Salon Details reads its data from `SALON_DATA_SOURCE`:

| Value | Data | Access |
|---|---|---|
| `encrypted` | Marissa's data, from the encrypted copy in the repository, opened with `SALON_DATA_PRIVATE_KEY` | Shared password `SALON_PASSWORD` (at least 20 characters: use a generated passphrase); never shown when no password is set |
| `sample` | Fictional sample salons, labeled "Sample data" | Open |
| `supabase` | The Leadership Hub database (see `supabase/README.md`) | Each person's role, checked by the database |
| unset | The private file, on a trusted machine only; never on Production | Password if `SALON_PASSWORD` is set |

Vercel settings for publishing (Production and Preview): `SALON_V2=on`, `SALON_DATA_SOURCE=encrypted`, `SALON_DATA_PRIVATE_KEY` (Sensitive), `SALON_PASSWORD` (Sensitive).

The encrypted copy uses a key pair (RSA-OAEP-256 wrapping a fresh AES-256-GCM key each time; format in `src/lib/salon/dataset-crypto.ts`). The private key is made in the browser of the person setting it up and pasted straight into Vercel, so it is never in the repository, a chat or a log. The encrypted file records the key's fingerprint (`keyId`), which the generator page also shows.

The unlock form allows 5 wrong passwords per address in 15 minutes (each wrong one also waits 0.8 s), accepts posts from the Hub's own pages only, and signs people in with a 7-day cookie limited to `/salon`. The count is kept per server instance, so the password itself must be unguessable: at least 20 characters, and in practice the 8-word passphrase from the key generator page (88 random bits). A Vercel Firewall rate-limit rule on POST `/salon/unlock` adds a limit shared by all instances when the project's plan offers one.

- **Update the data:** rebuild `data/private/salon-details.json`, run `node tools/salon-import/encrypt-dataset.mjs --fingerprint <fingerprint>`, commit the new `salon-dataset.enc.json`, deploy.
- **Check a deployment:** after someone unlocks the page, the deployment's runtime log shows `[salon] encrypted dataset opened: key <fingerprint>, content <checksum>`. Both values must match what the encryption script printed. A key that does not match logs `could not be opened` and the page shows nothing.
- **Change who can open it:** change `SALON_PASSWORD` in Vercel and redeploy. Everyone with the old password is signed out.
- **Replace the key:** generate a new pair with the key generator page, paste the private key into Vercel as `SALON_DATA_PRIVATE_KEY`, save the public key as `salon-data-public-key.txt`, run the encryption script with `--fingerprint` set to the value on the page (it refuses to write if they differ), commit and deploy. The old private key no longer opens anything in the repository's current copy.
- **Take it down:** remove `SALON_V2` (or set `SALON_DATA_SOURCE=sample`) and redeploy, or roll back to the previous Production deployment.

Tests for each mode: `npm run test:e2e:locked` (as published), `npm run test:e2e:sample`, `npm run test:e2e:salon` (private file, including the comparison with Marissa's page).
