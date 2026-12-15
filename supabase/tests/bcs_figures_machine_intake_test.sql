-- The nightly upload's database function (20270103120000_bcs_figures_machine_intake.sql). Synthetic users and invented numbers
-- only. Runs after bcs_figures_test.sql in the same database (so the admin import is re-tested with the migration in place).
-- Every check raises on failure.
\set ON_ERROR_STOP on

create function pg_temp.as_user(uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, false);
end $$;
create function pg_temp.expect_error(stmt text, code text) returns void language plpgsql as $$
begin
  execute stmt;
  raise exception 'expected error % but the statement succeeded: %', code, stmt;
exception when others then
  if sqlstate <> code then raise exception 'expected % but got % (%): %', code, sqlstate, sqlerrm, stmt; end if;
end $$;
create function pg_temp.fact(w text, src text, d text, store text, metric text, cur numeric, prior numeric, pct numeric) returns jsonb language sql as $$
  select jsonb_build_object('window', w, 'source', src, 'period_start', case when w = 'day' then d else '2026-11-23' end, 'period_end', d,
    'prior_start', null, 'prior_end', null, 'store_number', store, 'metric_code', metric, 'current_value', cur, 'prior_value', prior, 'pct_change', pct)
$$;
grant execute on function pg_temp.fact(text, text, text, text, text, numeric, numeric, numeric) to public;

-- 1. Grants: service_role only. Nobody signed in (not even a hub admin) or signed out can call it.
do $$ begin
  if has_function_privilege('anon', 'public.bcs_figures_import_machine(text, text, date, text[], jsonb)', 'execute') then raise exception 'anon can execute'; end if;
  if has_function_privilege('authenticated', 'public.bcs_figures_import_machine(text, text, date, text[], jsonb)', 'execute') then raise exception 'authenticated can execute'; end if;
  if not has_function_privilege('service_role', 'public.bcs_figures_import_machine(text, text, date, text[], jsonb)', 'execute') then raise exception 'service_role cannot execute'; end if;
  -- bcs_figures_import keeps its grants.
  if not has_function_privilege('authenticated', 'public.bcs_figures_import(text, text, date, text[], jsonb)', 'execute') then raise exception 'bcs_figures_import lost its grant'; end if;
  if has_function_privilege('anon', 'public.bcs_figures_import(text, text, date, text[], jsonb)', 'execute') then raise exception 'bcs_figures_import gained anon'; end if;
end $$;
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1'); -- a hub admin (from bcs_figures_test.sql)
select pg_temp.expect_error($$select public.bcs_figures_import_machine('m.xlsx', repeat('e', 64), '2026-12-13', '{}', jsonb_build_array(pg_temp.fact('ytd', 'summary', '2026-12-13', '0066', 'labor', 1, null, null)))$$, '42501');
reset role;
set role anon;
select pg_temp.expect_error($$select public.bcs_figures_import_machine('m.xlsx', repeat('e', 64), '2026-12-13', '{}', '[]')$$, '42501');
reset role;

-- 2. The existing rows (all from the hub admin's import) are marked 'admin'.
do $$ begin
  if exists (select 1 from bcs_figures.imports where import_source <> 'admin') or not exists (select 1 from bcs_figures.imports) then
    raise exception 'existing imports should be admin';
  end if;
end $$;

-- 3. As the service role: the same validation as bcs_figures_import, and nothing left behind by a refusal.
set role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', false);
select pg_temp.expect_error($$select public.bcs_figures_import_machine('m.xlsx', repeat('e', 64), '2026-12-13', '{}', jsonb_build_array(pg_temp.fact('ytd', 'summary', '2026-12-13', '0123', 'labor', 1, null, null)))$$, '22023');
select pg_temp.expect_error($$select public.bcs_figures_import_machine('m.xlsx', repeat('e', 64), '2026-12-13', '{}', jsonb_build_array(pg_temp.fact('ytd', 'summary', '2026-12-13', '0066', 'made_up', 1, null, null)))$$, '22023');
select pg_temp.expect_error($$select public.bcs_figures_import_machine('m.xlsx', repeat('e', 64), '2026-12-13', '{}', jsonb_build_array(pg_temp.fact('month', 'summary', '2026-12-13', '0066', 'labor', 1, null, null)))$$, '22023');
select pg_temp.expect_error($$select public.bcs_figures_import_machine('m.xlsx', repeat('e', 64), '2026-12-13', '{}', jsonb_build_array(pg_temp.fact('ytd', 'daily_data', '2026-12-13', '0066', 'labor', 1, null, null)))$$, '22023');
select pg_temp.expect_error($$select public.bcs_figures_import_machine('m.xlsx', repeat('e', 64), '2026-12-13', '{}', jsonb_build_array(pg_temp.fact('ytd', 'summary', '2026-12-13', '0066', 'labor', null, null, null)))$$, '22023');
select pg_temp.expect_error($$select public.bcs_figures_import_machine('m.xlsx', repeat('e', 64), '2026-12-13', '{}', jsonb_build_array(pg_temp.fact('ytd', 'summary', '2026-12-13', '0066', 'labor', 1, null, null), pg_temp.fact('ytd', 'summary', '2026-12-13', '0066', 'labor', 2, null, null)))$$, '22023');
select pg_temp.expect_error($$select public.bcs_figures_import_machine('m.xlsx', 'nothex', '2026-12-13', '{}', jsonb_build_array(pg_temp.fact('ytd', 'summary', '2026-12-13', '0066', 'labor', 1, null, null)))$$, '22023');
select pg_temp.expect_error($$select public.bcs_figures_import_machine('', repeat('e', 64), '2026-12-13', '{}', jsonb_build_array(pg_temp.fact('ytd', 'summary', '2026-12-13', '0066', 'labor', 1, null, null)))$$, '22023');
select pg_temp.expect_error($$select public.bcs_figures_import_machine('m.xlsx', repeat('e', 64), null, '{}', jsonb_build_array(pg_temp.fact('ytd', 'summary', '2026-12-13', '0066', 'labor', 1, null, null)))$$, '22023');
select pg_temp.expect_error($$select public.bcs_figures_import_machine('m.xlsx', repeat('e', 64), '2026-12-13', '{}', '[]')$$, '22023');
reset role;
do $$ begin if exists (select 1 from bcs_figures.imports where sha256 = repeat('e', 64)) then raise exception 'a refused upload left rows behind'; end if; end $$;

-- 4. An upload, then the same file again ('duplicate', nothing new), and a file the admin already imported ('duplicate').
set role service_role;
do $$
declare r jsonb; before integer;
begin
  r := public.bcs_figures_import_machine('BCS_Finished_Report_2026-12-13.xlsx', repeat('e', 64), '2026-12-13', array['NE Somewhere'], jsonb_build_array(
    pg_temp.fact('ytd', 'summary', '2026-12-13', '0066', 'net_sales_instore', 2000, null, null),
    pg_temp.fact('day', 'summary', '2026-12-13', '0067', 'net_sales_instore', 70, 60, 0.1667)));
  if r ->> 'status' <> 'imported' or (r ->> 'facts')::int <> 2 then raise exception 'expected imported, got %', r; end if;
  select count(*) into before from bcs_figures.facts;
  r := public.bcs_figures_import_machine('again.xlsx', repeat('e', 64), '2026-12-13', '{}', jsonb_build_array(pg_temp.fact('ytd', 'summary', '2026-12-13', '0066', 'net_sales_instore', 9, null, null)));
  if r ->> 'status' <> 'duplicate' then raise exception 'expected duplicate, got %', r; end if;
  r := public.bcs_figures_import_machine('admin-file.xlsx', repeat('a', 64), '2026-12-12', '{}', jsonb_build_array(pg_temp.fact('ytd', 'summary', '2026-12-12', '0066', 'net_sales_instore', 9, null, null)));
  if r ->> 'status' <> 'duplicate' then raise exception 'a file the admin imported should be duplicate, got %', r; end if;
  if (select count(*) from bcs_figures.facts) <> before then raise exception 'a duplicate added facts'; end if;
end $$;
reset role;

-- 5. The upload is recorded as the machine's, with no person, and the admin's import is unchanged.
do $$ begin
  if (select import_source from bcs_figures.imports where sha256 = repeat('e', 64)) <> 'machine' then raise exception 'source should be machine'; end if;
  if (select imported_by from bcs_figures.imports where sha256 = repeat('e', 64)) is not null then raise exception 'imported_by should be null'; end if;
  if (select skipped from bcs_figures.imports where sha256 = repeat('e', 64)) <> array['NE Somewhere'] then raise exception 'skipped wrong'; end if;
end $$;
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
do $$ declare r jsonb; begin
  r := public.bcs_figures_import('admin-after.xlsx', repeat('f', 64), '2026-12-13', '{}', jsonb_build_array(pg_temp.fact('ptd', 'summary', '2026-12-13', '0066', 'labor', 5, null, null)));
  if r ->> 'status' <> 'imported' then raise exception 'admin import broke: %', r; end if;
end $$;
reset role;
do $$ begin
  if (select import_source from bcs_figures.imports where sha256 = repeat('f', 64)) <> 'admin' then raise exception 'admin import should be admin'; end if;
  if (select imported_by from bcs_figures.imports where sha256 = repeat('f', 64)) is distinct from '00000000-0000-0000-0000-0000000000f1' then raise exception 'admin imported_by lost'; end if;
end $$;

-- 6. Readers see the machine's figures exactly as an admin import's.
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f2'); -- a reporting viewer
do $$ begin
  if (select current_value from public.bcs_figures_read('2026-12-13') where "window" = 'ytd' and store_number = '0066' and metric_code = 'net_sales_instore') <> 2000 then
    raise exception 'machine upload not readable';
  end if;
  if (select windows from public.bcs_figures_dates() where as_of = '2026-12-13') <> array['day', 'ptd', 'ytd'] then raise exception 'dates wrong'; end if;
end $$;
reset role;
