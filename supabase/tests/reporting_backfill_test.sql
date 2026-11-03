-- Backfill of Ask Sunny's Comp history (docs/reporting-backfill-from-sunny.sql) into the hub, on SYNTHETIC data only.
\set ON_ERROR_STOP on
set client_min_messages = warning;

create function pg_temp.eq(label text, actual text, expected text) returns void language plpgsql as $$
begin if actual is distinct from expected then raise exception '% : expected %, got %', label, expected, actual; end if; end $$;

create function pg_temp.ingest(p jsonb) returns jsonb language plpgsql as $$
declare r jsonb; begin set local role reporting_ingest; r := reporting.ingest_report(p); reset role; return r; end $$;

-- the approved salon map (numbers from the approved seed, codes invented for the test)
insert into salon.salons (code, sort, state, name, brand_code, phone, address, as_of, sheet, removed_note, tv, fix_counts) values
  ('T-A', 1, 'KS', 'A', 'x', '', '', '', 's', '', '{}', '{}'), ('T-B', 2, 'KS', 'B', 'x', '', '', '', 's', '', '{}', '{}'), ('T-C', 3, 'KS', 'C', 'x', '', '', '', 's', '', '{}', '{}');
insert into reporting.salon_map (sunny_salon_number, salon_code, company) values ('0306', 'T-A', 'JB and Associates'), ('0307', 'T-B', 'JB and Associates'), ('0468', 'T-C', 'JB and Associates');

-- 1. The payload query: one row per (date, sheet), only mappable live rows
select pg_temp.eq('payload count', (select count(*)::text from backfill_payloads), '4');
select pg_temp.eq('payloads', (select string_agg(sheet || ':' || period_end || ':' || row_count, ' ' order by sheet, period_end) from backfill_payloads),
  'mtd:2026-10-31:3 rolling:2026-10-25:1 rolling:2026-10-31:6 ytd:2026-10-31:3');
select pg_temp.eq('the not-approved salon, unknown code, missing value, unmapped sheet and superseded fact are not sent',
  (select count(*)::text from backfill_payloads, jsonb_array_elements(payload -> 'rows') r where r ->> 'salon_number' = '0999' or r ->> 'metric' = 'made_up_code' or r -> 'value' = 'null'::jsonb), '0');
select pg_temp.eq('descriptors ride only with the rolling payload of each month-to-date date',
  (select string_agg(sheet || ':' || period_end || ':' || jsonb_array_length(payload -> 'descriptors'), ' ' order by sheet, period_end) from backfill_payloads),
  'mtd:2026-10-31:0 rolling:2026-10-25:0 rolling:2026-10-31:2 ytd:2026-10-31:0');
select pg_temp.eq('only allowed descriptor keys: never district or region (a manager name in the source)',
  (select count(*)::text from backfill_payloads, jsonb_array_elements(payload -> 'descriptors') d, jsonb_object_keys(d -> 'values') k
    where k not in ('company','ownership','dma','pricing_plan','comp_flag','spa_pieces','spa_install_date','quintile_group','revenue_rank','salon_age','avg_client_age','market_consolidation','nearest_competitor_distance')), '0');
select pg_temp.eq('no manager-like text anywhere in any payload', (select count(*)::text from backfill_payloads where payload::text like '%Fixture, Dana%' or payload::text like '%Fixture, Robin%'), '0');

-- 2. Every payload goes through the reviewed ingest function (as the limited role), in one transaction that is rolled back (the dry run)
begin;
create temp table results as select period_end, sheet, pg_temp.ingest(payload) as r from backfill_payloads;
select pg_temp.eq('all ingested', (select string_agg(distinct r ->> 'status', ',') from results), 'ingested');
select pg_temp.eq('rows written per sheet', (select string_agg(sheet || ':' || (r ->> 'rows_written'), ' ' order by sheet, period_end) from results), 'mtd:3 rolling:1 rolling:6 ytd:3');
select pg_temp.eq('no unmapped (all four salons in the data are mapped or absent)', (select sum((r ->> 'unmapped')::int)::text from results), '0');
select pg_temp.eq('facts in the hub by sheet', (select string_agg(sheet || ':' || n, ' ' order by sheet) from (select sheet, count(*) n from reporting.comp_facts group by sheet) x), 'mtd:3 rolling:7 ytd:3');
select pg_temp.eq('basis years kept (2025 and 2026 on the rolling sheet, 2024 on the vs-2024 sheet)', (select string_agg(distinct coalesce(basis_year::text, 'none'), ',' order by coalesce(basis_year::text, 'none')) from reporting.comp_facts where sheet = 'rolling'), '2025,2026,none');
select pg_temp.eq('descriptors stored for the two salons', (select count(*)::text from reporting.comp_descriptors), '2');
select pg_temp.eq('rank and quintile arrive', (select string_agg(distinct (descriptors ->> 'revenue_rank') || (descriptors ->> 'quintile_group'), ',') from reporting.comp_descriptors), '4Top 20%');
-- running the whole thing again in the same transaction changes nothing (idempotent)
create temp table again as select pg_temp.ingest(payload) as r from backfill_payloads;
select pg_temp.eq('second run: already ingested', (select string_agg(distinct r ->> 'status', ',') from again), 'already_ingested');
select pg_temp.eq('second run: no new rows', (select count(*)::text from reporting.comp_facts), '13');
rollback;
select pg_temp.eq('dry run rolled back: nothing left', (select count(*)::text from reporting.comp_facts) || (select count(*)::text from reporting.files), '00');

-- 3. Apply for real (committed), then a REAL later delivery for the same date and sheet supersedes the backfilled rows
create temp table applied as select period_end, sheet, pg_temp.ingest(payload) as r from backfill_payloads;
select pg_temp.eq('applied', (select count(*)::text from reporting.comp_facts where superseded_by_ingestion_id is null), '13');
select pg_temp.eq('a real email for the same date and sheet supersedes (marks, never deletes)', pg_temp.ingest(jsonb_build_object(
  'family','comp_report','parser_key','comp_sales_mtd_rolling','parser_version','3','sha256',repeat('a',64),'message_id','<real@x>','received_at','2026-11-01T00:00:00Z',
  'size_bytes',10,'as_of','2026-10-31','warnings','[]'::jsonb,'descriptors','[]'::jsonb,
  'rows', jsonb_build_array(jsonb_build_object('salon_number','0306','metric','total_revenue','basis_year',2026,'window','rolling','value',1111))))->>'rows_superseded', '6');
select pg_temp.eq('old rows kept as superseded', (select count(*)::text from reporting.comp_facts where superseded_by_ingestion_id is not null), '6');

-- 4. The read functions give the Financials view what it needs: current vs last year, YTD
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000d1', 'admin@example.com');
insert into app.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000000d1', 'hub_admin');
set role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000d1', 'role', 'authenticated')::text, false);
select pg_temp.eq('YTD current, last year and % change for the latest YTD date',
  (select string_agg(basis_year::text || ':' || metric_code, ' ' order by metric_code, basis_year) from public.reporting_read_comp('2026-10-31') where sheet = 'ytd'),
  '2025:total_revenue 2026:total_revenue 2025:total_revenue_pct_change');
reset role;

\echo reporting backfill tests passed
