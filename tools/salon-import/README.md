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
| `encrypt-dataset.mjs` | Encrypts `data/private/salon-details.json` into `src/lib/salon/salon-dataset.enc.json` with the key in `data/private/salon-data.key` (both git-ignored except the encrypted file) | Yes |
| `make_sample.py` | Writes the fictional sample set `src/lib/salon/sample-dataset.json` (no company data) | Yes |
| `local_db.py` | Tests the Supabase migrations and the import on a local Postgres: exact round trip, counts, discrepancies, access rules (see `supabase/README.md`) | Yes |

## Rebuild Marissa's page (unchanged)

```bash
cd tools/salon-import/build && python3 run_build.py   # needs openpyxl; writes ../output/
```

Note: the ZIP's scripts and sources predate her published page. Rebuilding from them **drops 47 room records** (41 spa labels and 6 equipment changes). That's why the Hub reads her published page and keeps the ZIP values as the baseline. See the source discrepancy report in `data/private/docs/salon-details/`.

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
| `encrypted` | Marissa's data, from the encrypted copy in the repository, opened with `SALON_DATA_KEY` | Shared password `SALON_PASSWORD`; never shown when no password is set |
| `sample` | Fictional sample salons, labeled "Sample data" | Open |
| `supabase` | The Leadership Hub database (see `supabase/README.md`) | Each person's role, checked by the database |
| unset | The private file, on a trusted machine only; never on Production | Password if `SALON_PASSWORD` is set |

Vercel settings for publishing (Production and Preview): `SALON_V2=on`, `SALON_DATA_SOURCE=encrypted`, `SALON_DATA_KEY`, `SALON_PASSWORD`.

- **Update the data:** rebuild `data/private/salon-details.json`, run `node tools/salon-import/encrypt-dataset.mjs`, commit the new `salon-dataset.enc.json`, deploy.
- **Change who can open it:** change `SALON_PASSWORD` in Vercel and redeploy. Everyone with the old password is signed out.
- **Replace the key:** delete `data/private/salon-data.key`, run the encryption script (it makes a new key), set the new value as `SALON_DATA_KEY` in Vercel, commit and deploy.
- **Take it down:** remove `SALON_V2` (or set `SALON_DATA_SOURCE=sample`) and redeploy, or roll back to the previous Production deployment.

Tests for each mode: `npm run test:e2e:locked` (as published), `npm run test:e2e:sample`, `npm run test:e2e:salon` (private file, including the comparison with Marissa's page).
