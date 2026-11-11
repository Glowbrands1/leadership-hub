-- Reporting migrations (20261120120000 / 100 / 200). Synthetic data only: invented salons, names and figures.
-- Every check raises on failure.
--
-- REVIEW QUERY for the real project (run read-only AFTER the migrations are applied; it must return no rows):
--   select 'table' as kind, n.nspname || '.' || c.relname as object
--     from pg_class c join pg_namespace n on n.oid = c.relnamespace
--    where n.nspname not in ('pg_catalog', 'information_schema', 'pg_toast') and c.relkind in ('r','v','m','f','p')
--      and (has_table_privilege('reporting_ingest', c.oid, 'select,insert,update,delete,truncate,references,trigger')
--           or has_any_column_privilege('reporting_ingest', c.oid, 'select,insert,update,references'))
--   union all
--   select 'function', p.oid::regprocedure::text
--     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--    where n.nspname not in ('pg_catalog', 'information_schema') and n.nspname not like 'pg\_temp\_%'
--      and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
--      and has_function_privilege('reporting_ingest', p.oid, 'execute') and has_schema_privilege('reporting_ingest', n.oid, 'usage')
--      and p.oid::regprocedure::text <> 'reporting.ingest_report(jsonb)';
--
-- RUN ON A SUPABASE BRANCH BEFORE PRODUCTION (forced RLS + the owner_only policy). Read-only, expect the stated results:
--   select current_user, (select rolbypassrls from pg_roles where rolname = current_user) as owner_bypasses_rls;   -- the migrating role; either value is fine
--   select c.relname, c.relrowsecurity, c.relforcerowsecurity, (select count(*) from pg_policy p where p.polrelid = c.oid) as policies
--     from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'reporting' and c.relkind = 'r';  -- all true, true, 1
--   select polname, pg_get_userbyid(unnest(polroles)) from pg_policy where polrelid = 'reporting.files'::regclass;     -- owner_only, <the migrating role>
-- Then, connected as reporting_ingest (branch only, synthetic payload for a disabled family, writes nothing):
--   select reporting.ingest_report('{"family":"bed_usage","parser_key":"x","parser_version":"1","sha256":"' || repeat('0',64) || '","received_at":"2026-01-01T00:00:00Z","size_bytes":1,"as_of":"2026-01-01","rows":[]}');  -- {"status": "family_disabled"}
\set ON_ERROR_STOP on
set client_min_messages = warning;

create function pg_temp.expect_error(stmt text, code text) returns void language plpgsql as $$
begin
  execute stmt;
  raise exception 'expected error % but the statement succeeded: %', code, stmt;
exception when others then
  if sqlstate <> code then raise exception 'expected % but got % (%): %', code, sqlstate, sqlerrm, stmt; end if;
end $$;

create function pg_temp.eq(label text, actual text, expected text) returns void language plpgsql as $$
begin
  if actual is distinct from expected then raise exception '% : expected %, got %', label, expected, actual; end if;
end $$;

create function pg_temp.as_user(uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, false);
end $$;

-- Calls the ingest function exactly as the webhook would: as the limited role.
create function pg_temp.ingest(p jsonb) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  set local role reporting_ingest;
  r := reporting.ingest_report(p);
  reset role;
  return r;
end $$;

create function pg_temp.sha(n int) returns text language sql as $$ select lpad(to_hex(n), 64, '0') $$;

create function pg_temp.payload(fam text, n int, msg text, as_of text, rows jsonb, descs jsonb default '[]', pkey text default null)
returns jsonb language sql as $$
  select jsonb_build_object('family', fam, 'parser_key', coalesce(pkey, fam), 'parser_version', '1.0.0', 'sha256', pg_temp.sha(n),
    'message_id', msg, 'delivery_id', 'd' || n, 'sender', 'reports@example.com', 'received_at', '2026-11-01T12:00:00Z',
    'size_bytes', 1000, 'as_of', as_of, 'fingerprint', 'fp1', 'warnings', '[]'::jsonb, 'rows', rows, 'descriptors', descs)
$$;

-- Fixtures: three salons, two mapped, aliases for name-only reports.
insert into salon.salons (code, sort, state, name, brand_code, phone, address, as_of, sheet, removed_note, tv, fix_counts) values
  ('KS-AAA', 1, 'KS', 'Alpha', 'x', '', '', '', 's', '', '{}', '{}'),
  ('KS-BBB', 2, 'KS', 'Beta',  'x', '', '', '', 's', '', '{}', '{}'),
  ('KS-CCC', 3, 'KS', 'Gamma', 'x', '', '', '', 's', '', '{}', '{}');
insert into reporting.salon_map (sunny_salon_number, salon_code, region, company) values ('0468', 'KS-AAA', 'West', 'JB and Associates'), ('0512', 'KS-BBB', 'East', 'Other Holdings Co');
insert into reporting.salon_aliases (company, store_name, sunny_salon_number) values ('JB and Associates', 'Alpha Salon', '0468'), ('Other Holdings Co', 'Beta Salon', '0512');

-- 1. Catalog: the ingest role can do exactly one thing ----------------------------------------------------------
do $$ declare r record; bad text; begin
  select * into r from pg_roles where rolname = 'reporting_ingest';
  if not found then raise exception 'role reporting_ingest missing'; end if;
  if r.rolsuper or r.rolcreatedb or r.rolcreaterole or r.rolreplication or r.rolbypassrls or r.rolinherit then
    raise exception 'reporting_ingest has a powerful attribute'; end if;
  if not r.rolcanlogin then raise exception 'reporting_ingest must be able to log in'; end if;
  if r.rolconnlimit not between 1 and 5 then raise exception 'connection limit must be small, got %', r.rolconnlimit; end if;
  if not (r.rolconfig @> array['statement_timeout=60s'] and r.rolconfig @> array['lock_timeout=5s']) then
    raise exception 'timeouts not set: %', r.rolconfig; end if;
  if (select a.rolpassword from pg_authid a where a.rolname = 'reporting_ingest') is not null then raise exception 'migration must not set a password'; end if;
  if exists (select 1 from pg_auth_members m where m.member = r.oid) then raise exception 'reporting_ingest is a member of another role'; end if;
  if exists (select 1 from pg_class c where c.relowner = r.oid) or exists (select 1 from pg_proc p where p.proowner = r.oid) then
    raise exception 'reporting_ingest owns objects'; end if;

  -- No privilege of any kind on any table, view, sequence (table level or column level).
  select string_agg(n.nspname || '.' || c.relname, ', ') into bad
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname not in ('pg_catalog', 'information_schema', 'pg_toast') and c.relkind in ('r', 'v', 'm', 'f', 'p')
     and (has_table_privilege('reporting_ingest', c.oid, 'select,insert,update,delete,truncate,references,trigger')
          or has_any_column_privilege('reporting_ingest', c.oid, 'select,insert,update,references'));
  if bad is not null then raise exception 'reporting_ingest has table privileges on: %', bad; end if;
  select string_agg(n.nspname || '.' || c.relname, ', ') into bad
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname not in ('pg_catalog', 'information_schema', 'pg_toast') and c.relkind = 'S'
     and case when c.relkind = 'S' then has_sequence_privilege('reporting_ingest', c.oid, 'usage,select,update') end;
  if bad is not null then raise exception 'reporting_ingest has sequence privileges on: %', bad; end if;

  -- The only callable function: reporting.ingest_report(jsonb).
  select string_agg(p.oid::regprocedure::text, ', ') into bad
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname not in ('pg_catalog', 'information_schema') and n.nspname not like 'pg\_temp\_%'
     and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')  -- stateless extension helpers (pgcrypto, uuid) reach PUBLIC by default and read no data
     and has_function_privilege('reporting_ingest', p.oid, 'execute') and has_schema_privilege('reporting_ingest', n.oid, 'usage')
     and p.oid::regprocedure::text <> 'reporting.ingest_report(jsonb)';
  if bad is not null then raise exception 'reporting_ingest can call: %', bad; end if;
  if not has_function_privilege('reporting_ingest', 'reporting.ingest_report(jsonb)', 'execute') then
    raise exception 'reporting_ingest cannot call ingest_report'; end if;

  -- Schemas: USAGE on reporting only (not app, salon, l10, auth, storage); never CREATE anywhere.
  select string_agg(n.nspname, ', ') into bad from pg_namespace n
   where n.nspname not in ('pg_catalog', 'information_schema', 'pg_toast', 'reporting', 'public')
     and n.nspname not like 'pg\_temp\_%' and n.nspname not like 'pg\_toast\_temp\_%'
     and has_schema_privilege('reporting_ingest', n.oid, 'usage');
  if bad is not null then raise exception 'reporting_ingest has USAGE on schemas: %', bad; end if;
  select string_agg(n.nspname, ', ') into bad from pg_namespace n
   where n.nspname not like 'pg\_%' and n.nspname <> 'information_schema' and has_schema_privilege('reporting_ingest', n.oid, 'create');
  if bad is not null then raise exception 'reporting_ingest can CREATE in: %', bad; end if;

  -- Nobody else can call the ingest function; the function is hardened.
  if has_function_privilege('anon', 'reporting.ingest_report(jsonb)', 'execute') or has_function_privilege('authenticated', 'reporting.ingest_report(jsonb)', 'execute')
     or has_function_privilege('service_role', 'reporting.ingest_report(jsonb)', 'execute') then
    raise exception 'ingest_report callable by an API role'; end if;
  if not exists (select 1 from pg_proc p where p.oid = 'reporting.ingest_report(jsonb)'::regprocedure and p.prosecdef and p.proconfig @> array['search_path=""']) then
    raise exception 'ingest_report must be security definer with search_path empty'; end if;

  -- Every reporting table: RLS enabled and forced; no API role holds any privilege.
  select string_agg(c.relname, ', ') into bad from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'reporting' and c.relkind = 'r' and not (c.relrowsecurity and c.relforcerowsecurity);
  if bad is not null then raise exception 'RLS not enabled and forced on: %', bad; end if;
  select string_agg(c.relname || ' ' || g, ', ') into bad
    from pg_class c join pg_namespace n on n.oid = c.relnamespace, unnest(array['anon', 'authenticated', 'service_role']) g
   where n.nspname = 'reporting' and c.relkind = 'r'
     and (has_table_privilege(g, c.oid, 'select,insert,update,delete,truncate,references,trigger')
          or has_any_column_privilege(g, c.oid, 'select,insert,update,references'));
  if bad is not null then raise exception 'an API role has table privileges: %', bad; end if;
  -- reporting_viewer is defined and granted to nobody.
  if not exists (select 1 from app.roles where role = 'reporting_viewer') then raise exception 'reporting_viewer missing'; end if;
  if exists (select 1 from app.user_roles where role = 'reporting_viewer') then raise exception 'reporting_viewer must not be granted by a migration'; end if;
  -- First three families on; Bed Usage and Spa Wellness off.
  if (select string_agg(family, ',' order by family) from reporting.sources where enabled) <> 'comp_report,sales_totals,spa_engagement' then
    raise exception 'wrong families enabled'; end if;
end $$;

-- 2. The ingest role cannot read anything (and can only call the one function) -----------------------------------
set role reporting_ingest;
select pg_temp.expect_error('select 1 from reporting.files', '42501');
select pg_temp.expect_error('select 1 from reporting.salon_map', '42501');
select pg_temp.expect_error('select 1 from reporting.sales_facts', '42501');
select pg_temp.expect_error('select 1 from reporting.ingestions', '42501');
select pg_temp.expect_error('insert into reporting.salon_map (sunny_salon_number, salon_code) values (''0999'', ''KS-CCC'')', '42501');
select pg_temp.expect_error('insert into reporting.files (family, sha256, received_at, size_bytes) values (''sales_totals'', repeat(''a'', 64), now(), 1)', '42501');
select pg_temp.expect_error('delete from reporting.sales_facts', '42501');
select pg_temp.expect_error('select 1 from app.user_roles', '42501');
select pg_temp.expect_error('insert into app.user_roles (user_id, role) values (gen_random_uuid(), ''hub_admin'')', '42501');
select pg_temp.expect_error('select 1 from salon.salons', '42501');
select pg_temp.expect_error('select app.has_role(''hub_admin'')', '42501');
select pg_temp.expect_error('select * from reporting.read_status()', '42501');
select pg_temp.expect_error('select * from reporting.read_sales()', '42501');
select pg_temp.expect_error('create table public.x (a int)', '42501');
select pg_temp.expect_error('create schema nope', '42501');
reset role;

-- 3. Other roles: anon has nothing; signed-in people have no table access --------------------------------------------
set role anon;
select pg_temp.expect_error('select 1 from reporting.files', '42501');
select pg_temp.expect_error('select * from reporting.read_status()', '42501');
select pg_temp.expect_error('select reporting.ingest_report(''{}''::jsonb)', '42501');
reset role;
set role authenticated;
select pg_temp.expect_error('select 1 from reporting.comp_facts', '42501');
select pg_temp.expect_error('select 1 from reporting.salon_map', '42501');
select pg_temp.expect_error('select reporting.ingest_report(''{}''::jsonb)', '42501');
reset role;

-- 4. Ingest: Sales Totals ----------------------------------------------------------------------------------------
select pg_temp.eq('bad sha', pg_temp.ingest(pg_temp.payload('sales_totals', 1, 'm1', '2026-10-30', '[]') || '{"sha256":"xyz"}')->>'status', 'rejected');
select pg_temp.eq('not an object', pg_temp.ingest('[1,2]'::jsonb)->>'status', 'rejected');
select pg_temp.eq('string value', pg_temp.ingest(pg_temp.payload('sales_totals', 1, 'm1', '2026-10-30',
  '[{"store_name":"Alpha Salon","company":"JB and Associates","metric":"tans","window":"mtd","value":"12"}]'))->>'status', 'rejected');
select pg_temp.eq('unknown family', pg_temp.ingest(pg_temp.payload('nope', 1, 'm1', '2026-10-30', '[]'))->>'status', 'rejected');
select pg_temp.eq('family off', pg_temp.ingest(pg_temp.payload('bed_usage', 1, 'm1', '2026-10-30', '[]'))->>'status', 'family_disabled');
select pg_temp.eq('nothing written by bad payloads', (select count(*)::text from reporting.files), '0');

select pg_temp.eq('first sales file', pg_temp.ingest(pg_temp.payload('sales_totals', 10, 'm10', '2026-10-30', '[
  {"store_name":"Alpha Salon","company":"JB and Associates","metric":"grand_total","window":"mtd","value":1000.5},
  {"store_name":"Alpha Salon","company":"JB and Associates","metric":"tans","window":"daily","value":40},
  {"store_name":"Beta Salon","company":"Other Holdings Co","metric":"grand_total","window":"mtd","value":2000},
  {"store_name":"Gamma Unmapped","company":"JB and Associates","metric":"tans","window":"mtd","value":1},
  {"group":"all_salons","salon_count":12,"metric":"ppta","window":"mtd","value":9.1},
  {"store_name":"Beta Salon","company":"Other Holdings Co","metric":"efts","window":"mtd","value":null}]'))->>'status', 'ingested_with_rejections');
select pg_temp.eq('rows written', (select count(*)::text from reporting.sales_facts where superseded_by_ingestion_id is null), '4');
select pg_temp.eq('unmapped recorded by name and count', (select identifier || ':' || row_count from reporting.rejected_rows), 'Gamma Unmapped (JB and Associates):1');
select pg_temp.eq('status recorded', (select status from reporting.ingestions), 'succeeded_with_rejections');
select pg_temp.eq('unmapped never becomes a fact', (select count(*)::text from reporting.sales_facts where metric_code = 'tans' and win = 'mtd'), '0');
select pg_temp.eq('summary stored with salon count', (select salon_count::text || group_code from reporting.sales_facts where group_code is not null), '12all_salons');
select pg_temp.eq('no bytes stored: files hold only a hash', (select count(*)::text from reporting.files where sha256 = pg_temp.sha(10)), '1');

select pg_temp.eq('same file again', pg_temp.ingest(pg_temp.payload('sales_totals', 10, 'm10', '2026-10-30', '[]'))->>'status', 'already_ingested');
select pg_temp.eq('no change', (select count(*)::text from reporting.sales_facts), '4');
select pg_temp.eq('same email, different file', pg_temp.ingest(pg_temp.payload('sales_totals', 11, 'm10', '2026-10-30', '[]'))->>'status', 'duplicate_message');

select pg_temp.eq('different date supersedes nothing', pg_temp.ingest(pg_temp.payload('sales_totals', 12, 'm12', '2026-10-31', '[
  {"store_name":"Alpha Salon","company":"JB and Associates","metric":"grand_total","window":"mtd","value":1500}]'))->>'status', 'ingested');
select pg_temp.eq('live after next day', (select count(*)::text from reporting.sales_facts where superseded_by_ingestion_id is null), '5');
select pg_temp.eq('superseded after next day', (select count(*)::text from reporting.sales_facts where superseded_by_ingestion_id is not null), '0');

select pg_temp.eq('corrected file', pg_temp.ingest(pg_temp.payload('sales_totals', 13, 'm13', '2026-10-30', '[
  {"store_name":"Alpha Salon","company":"JB and Associates","metric":"grand_total","window":"mtd","value":1100}]'))->>'status', 'ingested');
select pg_temp.eq('old rows marked, not deleted', (select count(*)::text from reporting.sales_facts where superseded_by_ingestion_id is not null), '4');
select pg_temp.eq('one live row for the corrected date', (select count(*)::text from reporting.sales_facts where superseded_by_ingestion_id is null and report_date = '2026-10-30'), '1');
select pg_temp.eq('the other date untouched', (select count(*)::text from reporting.sales_facts where superseded_by_ingestion_id is null and report_date = '2026-10-31'), '1');

select pg_temp.eq('unknown metric', pg_temp.ingest(pg_temp.payload('sales_totals', 14, 'm14', '2026-11-02', '[
  {"store_name":"Alpha Salon","company":"JB and Associates","metric":"made_up","window":"mtd","value":1}]'))->>'reason', 'unknown_metric');
select pg_temp.eq('bad window', pg_temp.ingest(pg_temp.payload('sales_totals', 15, 'm15', '2026-11-02', '[
  {"store_name":"Alpha Salon","company":"JB and Associates","metric":"tans","window":"weekly","value":1}]'))->>'reason', 'bad_rows');
select pg_temp.eq('duplicate rows', pg_temp.ingest(pg_temp.payload('sales_totals', 16, 'm16', '2026-11-02', '[
  {"store_name":"Alpha Salon","company":"JB and Associates","metric":"tans","window":"mtd","value":1},
  {"store_name":"Alpha Salon","company":"JB and Associates","metric":"tans","window":"mtd","value":2}]'))->>'reason', 'duplicate_rows');
select pg_temp.eq('summary needs a count', pg_temp.ingest(pg_temp.payload('sales_totals', 17, 'm17', '2026-11-02', '[
  {"group":"all_salons","metric":"ppta","window":"mtd","value":1}]'))->>'reason', 'bad_rows');
select pg_temp.eq('failures write no facts', (select count(*)::text from reporting.sales_facts where report_date = '2026-11-02'), '0');

-- zero mapped salons fails (recorded), and the same file can be retried once the map is fixed
select pg_temp.eq('zero salons', pg_temp.ingest(pg_temp.payload('sales_totals', 18, 'm18', '2026-11-03', '[
  {"store_name":"Gamma Salon","company":"JB and Associates","metric":"tans","window":"mtd","value":5}]'))->>'reason', 'no_mapped_salons');
select pg_temp.eq('failed attempt recorded', (select status from reporting.ingestions where failure_reason = 'no_mapped_salons'), 'failed');
insert into reporting.salon_map (sunny_salon_number, salon_code) values ('0777', 'KS-CCC');
insert into reporting.salon_aliases (company, store_name, sunny_salon_number) values ('JB and Associates', 'Gamma Salon', '0777');
select pg_temp.eq('retry after the map is fixed', pg_temp.ingest(pg_temp.payload('sales_totals', 18, 'm18', '2026-11-03', '[
  {"store_name":"Gamma Salon","company":"JB and Associates","metric":"tans","window":"mtd","value":5}]'))->>'status', 'ingested');
select pg_temp.eq('file row reused', (select count(*)::text from reporting.files where sha256 = pg_temp.sha(18)), '1');
select pg_temp.eq('two attempts', (select count(*)::text from reporting.ingestions i join reporting.files f on f.id = i.file_id where f.sha256 = pg_temp.sha(18)), '2');
-- exact match only: a near-miss name is rejected, never matched
-- two companies, the SAME store name: each row goes to its own company's salon, never the other's
insert into salon.salons (code, sort, state, name, brand_code, phone, address, as_of, sheet, removed_note, tv, fix_counts) values ('KS-DDD', 4, 'KS', 'Delta', 'x', '', '', '', 's', '', '{}', '{}');
insert into reporting.salon_map (sunny_salon_number, salon_code, company) values ('0888', 'KS-DDD', 'Buff City Fixture Co');
insert into reporting.salon_aliases (company, store_name, sunny_salon_number) values ('Buff City Fixture Co', 'Alpha Salon', '0888');
select pg_temp.eq('same store name in two companies', pg_temp.ingest(pg_temp.payload('sales_totals', 20, 'm20', '2026-11-09', '[
  {"store_name":"Alpha Salon","company":"JB and Associates","metric":"tans","window":"mtd","value":5},
  {"store_name":"Alpha Salon","company":"Buff City Fixture Co","metric":"tans","window":"mtd","value":7},
  {"store_name":"Alpha Salon","company":"A Third Company","metric":"tans","window":"mtd","value":9}]'))->>'status', 'ingested_with_rejections');
select pg_temp.eq('each landed on its own company salon', (select string_agg(salon_code || '=' || value::text, ',' order by salon_code) from reporting.sales_facts where report_date = '2026-11-09'), 'KS-AAA=5,KS-DDD=7');
select pg_temp.eq('the third company is listed with its company, not merged', (select r.identifier from reporting.rejected_rows r join reporting.ingestions i on i.id = r.ingestion_id where i.as_of = '2026-11-09'), 'Alpha Salon (A Third Company)');
select pg_temp.eq('a salon row with no company cannot match by name', pg_temp.ingest(pg_temp.payload('sales_totals', 21, 'm21', '2026-11-10', '[
  {"store_name":"Alpha Salon","metric":"tans","window":"mtd","value":5}]'))->>'reason', 'bad_rows');
select pg_temp.eq('near miss is not matched', pg_temp.ingest(pg_temp.payload('sales_totals', 19, 'm19', '2026-11-04', '[
  {"store_name":"Alpha Salon","company":"JB and Associates","metric":"tans","window":"mtd","value":5},
  {"store_name":"Alpha Salons","company":"JB and Associates","metric":"tans","window":"mtd","value":6}]'))->>'unmapped', '1');

-- 5. Ingest: Comp Report and Spa Engagement -------------------------------------------------------------------------
select pg_temp.eq('comp', pg_temp.ingest(pg_temp.payload('comp_report', 30, 'm30', '2026-10-31', '[
  {"salon_number":"0468","metric":"total_revenue","window":"mtd","basis_year":2026,"value":5000},
  {"salon_number":"0468","metric":"total_revenue","window":"mtd","basis_year":2024,"value":4000},
  {"salon_number":"0468","metric":"total_revenue_pct_change","window":"mtd","basis_year":2024,"value":0.25},
  {"salon_number":"0512","metric":"total_tans","window":"ytd","basis_year":2026,"value":900},
  {"salon_number":"0512","metric":"total_tans_last_3m_current","window":"rolling_3","value":300},
  {"salon_number":"9999","metric":"total_tans","window":"mtd","basis_year":2026,"value":1}]',
  '[{"salon_number":"0468","values":{"dma":"Synthetic Metro","comp_flag":true}}]'))->>'status', 'ingested_with_rejections');
select pg_temp.eq('comp rows', (select count(*)::text from reporting.comp_facts), '5');
select pg_temp.eq('comp descriptor', (select descriptors->>'dma' from reporting.comp_descriptors), 'Synthetic Metro');
select pg_temp.eq('parser keys carry digits (comp_sales_mtd_vs_2024)', pg_temp.ingest(pg_temp.payload('comp_report', 37, 'm37', '2026-12-31', '[
  {"salon_number":"0468","metric":"total_tans","window":"mtd","basis_year":2026,"value":1}]', '[]', 'comp_sales_mtd_vs_2024'))->>'status', 'ingested');
select pg_temp.eq('comp salon needs a number', pg_temp.ingest(pg_temp.payload('comp_report', 31, 'm31', '2026-11-30', '[
  {"store_name":"Alpha Salon","company":"JB and Associates","metric":"total_tans","window":"mtd","basis_year":2026,"value":1}]'))->>'reason', 'bad_rows');
select pg_temp.eq('manager key refused (D7)', pg_temp.ingest(pg_temp.payload('comp_report', 32, 'm32', '2026-11-30', '[
  {"salon_number":"0468","metric":"total_tans","window":"mtd","basis_year":2026,"value":1}]',
  '[{"salon_number":"0468","values":{"manager":"Someone"}}]'))->>'reason', 'bad_descriptor');
select pg_temp.eq('formula start refused', pg_temp.ingest(pg_temp.payload('comp_report', 33, 'm33', '2026-11-30', '[
  {"salon_number":"0468","metric":"total_tans","window":"mtd","basis_year":2026,"value":1}]',
  '[{"salon_number":"0468","values":{"district":"=HYPERLINK(1)"}}]'))->>'reason', 'bad_descriptor');
select pg_temp.eq('comp correction supersedes same period and sheet only', pg_temp.ingest(pg_temp.payload('comp_report', 34, 'm34', '2026-10-31', '[
  {"salon_number":"0468","metric":"total_revenue","window":"mtd","basis_year":2026,"value":5100}]'))->>'rows_superseded', '3');
select pg_temp.eq('ytd sheet untouched', (select count(*)::text from reporting.comp_facts where sheet = 'ytd' and superseded_by_ingestion_id is null), '1');

select pg_temp.eq('spa', pg_temp.ingest(pg_temp.payload('spa_engagement', 40, 'm40', '2026-10-31', '[
  {"store_name":"Alpha Salon","company":"JB and Associates","metric":"spa_sessions","value":120},
  {"salon_number":"0512","metric":"spa_beds","value":2},
  {"salon_number":"0512","metric":"rank_spa_sessions_per_bed","value":1}]'))->>'status', 'ingested');
select pg_temp.eq('spa rows', (select count(*)::text from reporting.spa_facts), '3');
select pg_temp.eq('spa window not allowed', pg_temp.ingest(pg_temp.payload('spa_engagement', 41, 'm41', '2026-11-30', '[
  {"store_name":"Alpha Salon","company":"JB and Associates","metric":"spa_sessions","window":"mtd","value":1}]'))->>'reason', 'bad_rows');

-- 5b. Every company's salons are accepted when mapped; an unmapped salon of any company is rejected and listed by name
select pg_temp.eq('two companies mapped: both ingested', pg_temp.ingest(pg_temp.payload('spa_engagement', 42, 'm42', '2026-11-05', '[
  {"salon_number":"0468","metric":"spa_sessions","value":10},
  {"salon_number":"0512","metric":"spa_sessions","value":20},
  {"salon_number":"0999","metric":"spa_sessions","value":30}]'))->>'status', 'ingested_with_rejections');
select pg_temp.eq('both mapped companies have facts', (select string_agg(m.company, ',' order by m.company) from reporting.spa_facts f join reporting.salon_map m on m.salon_code = f.salon_code where f.report_date = '2026-11-05'), 'JB and Associates,Other Holdings Co');
select pg_temp.eq('an unmapped salon of another company is listed with its number', (select identifier from reporting.rejected_rows r join reporting.ingestions i on i.id = r.ingestion_id where i.as_of = '2026-11-05'), '0999');
select pg_temp.eq('blank-company salons are counted, stored and reported', pg_temp.ingest(pg_temp.payload('spa_engagement', 43, 'm43', '2026-11-06', '[
  {"salon_number":"0468","metric":"spa_sessions","value":10}]') || '{"skipped_blank_company": 4}')->>'skipped_blank_company', '4');
select pg_temp.eq('skipped count is on the ingestion', (select skipped_blank_company::text from reporting.ingestions where as_of = '2026-11-06'), '4');
select pg_temp.eq('a bad skipped count is a bad payload', pg_temp.ingest(pg_temp.payload('spa_engagement', 44, 'm44', '2026-11-07', '[]') || '{"skipped_blank_company": -1}')->>'status', 'rejected');
select pg_temp.eq('company is stored per salon', (select company from reporting.salon_map where sunny_salon_number = '0512'), 'Other Holdings Co');

-- 6. Reads: only people holding the role (hub_admin implies it) --------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000c1', 'admin@example.com'),
  ('00000000-0000-0000-0000-0000000000c2', 'viewer@example.com'),
  ('00000000-0000-0000-0000-0000000000c3', 'salon@example.com'),
  ('00000000-0000-0000-0000-0000000000c4', 'nobody@example.com');
insert into app.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000c1', 'hub_admin'),
  ('00000000-0000-0000-0000-0000000000c2', 'reporting_viewer'),
  ('00000000-0000-0000-0000-0000000000c3', 'salon_viewer');

set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select pg_temp.eq('admin: status rows', (select count(*)::text from public.reporting_read_status()), '5');
select pg_temp.eq('admin: status carries the skipped count of the latest spa report', (select skipped_blank_company::text from public.reporting_read_status() where family = 'spa_engagement'), '4');
select pg_temp.eq('admin: sales default is the newest date with data', (select max(report_date)::text from public.reporting_read_sales()), '2026-11-09');
select pg_temp.eq('admin: sales for 2026-10-30 holds only the live correction', (select count(*)::text from public.reporting_read_sales('2026-10-30')), '1');
select pg_temp.eq('admin: salon name joined', (select salon_name from public.reporting_read_sales('2026-10-30')), 'Alpha');
select pg_temp.eq('admin: comp', (select count(*)::text from public.reporting_read_comp('2026-10-31')), '3');
select pg_temp.eq('admin: comp descriptors', (select count(*)::text from public.reporting_read_comp_descriptors()), '1');
select pg_temp.eq('admin: spa', (select count(*)::text from public.reporting_read_spa('2026-10-31')), '3');
select pg_temp.eq('admin: reads expose company per salon', (select string_agg(distinct company, ',' order by company) from public.reporting_read_spa('2026-11-05')), 'JB and Associates,Other Holdings Co');
select pg_temp.eq('admin: dates', (select count(*)::text from public.reporting_read_report_dates('sales_totals')), '5');
select pg_temp.eq('admin: rejections shown for the report on that date', (select identifier || ':' || row_count from public.reporting_read_rejections('sales_totals', '2026-11-04')), 'Alpha Salons (JB and Associates):1');
select pg_temp.eq('admin: rejections of the first file are superseded by the correction', (select count(*)::text from public.reporting_read_rejections('sales_totals', '2026-10-30')), '0');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
select pg_temp.eq('viewer role: reads', (select count(*)::text from public.reporting_read_spa('2026-10-31')), '3');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c3');
select pg_temp.eq('salon_viewer: nothing', (select count(*)::text from public.reporting_read_sales()) || (select count(*)::text from public.reporting_read_status()) || (select count(*)::text from public.reporting_read_comp()), '000');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c4');
select pg_temp.eq('no role: nothing', (select count(*)::text from public.reporting_read_spa()) || (select count(*)::text from public.reporting_read_report_dates('comp_report')), '00');
reset role;
-- no signed-in person at all
set role authenticated;
select set_config('request.jwt.claims', '', false);
select pg_temp.eq('no session: nothing', (select count(*)::text from public.reporting_read_sales()), '0');
reset role;

-- the path the app uses is public.reporting_read_*; the reporting.read_* functions behind them are closed to everyone
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select pg_temp.expect_error('select * from reporting.read_status()', '42501');
select pg_temp.expect_error('select * from reporting.read_sales()', '42501');
reset role;
set role anon;
select pg_temp.expect_error('select * from public.reporting_read_status()', '42501');
reset role;
set role reporting_ingest;
select pg_temp.expect_error('select * from public.reporting_read_sales()', '42501');
reset role;
do $$ begin
  if has_schema_privilege('authenticated', 'reporting', 'usage') then raise exception 'authenticated must not have USAGE on reporting'; end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'reporting\_read\_%'
             and (not p.prosecdef or not p.proconfig @> array['search_path=""'] or not has_function_privilege('authenticated', p.oid, 'execute')
                  or has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('reporting_ingest', p.oid, 'execute'))) then
    raise exception 'a public.reporting_read_* wrapper is not hardened';
  end if;
  if (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'reporting\_read\_%') <> 7 then
    raise exception 'expected 7 wrappers'; end if;
end $$;

\echo reporting tests passed
