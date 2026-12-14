-- BCS figures on Financials (20270101120000_bcs_figures.sql). Synthetic users and invented numbers only. Every check raises on failure.
\set ON_ERROR_STOP on

insert into app.roles (role, description) values ('reporting_viewer', 'test'), ('meeting_leadership', 'test') on conflict do nothing;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000f1', 'f-admin@example.com'),
  ('00000000-0000-0000-0000-0000000000f2', 'f-viewer@example.com'),
  ('00000000-0000-0000-0000-0000000000f3', 'f-meeting@example.com');
insert into app.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000f1', 'hub_admin'),
  ('00000000-0000-0000-0000-0000000000f2', 'reporting_viewer'),
  ('00000000-0000-0000-0000-0000000000f3', 'meeting_leadership');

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

set role authenticated;

-- 1. Nobody can touch the tables directly.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select pg_temp.expect_error($$select * from bcs_figures.facts$$, '42501');
select pg_temp.expect_error($$insert into bcs_figures.imports (sha256, file_name, as_of, windows, stores, facts) values (repeat('a', 64), 'x', '2026-12-12', '{}', 1, 1)$$, '42501');

-- 2. Only hub admins import.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f2');
select pg_temp.expect_error($$select public.bcs_figures_import('a.xlsx', repeat('a', 64), '2026-12-12', '{}', jsonb_build_array(pg_temp.fact('ytd', 'summary', '2026-12-12', '0066', 'net_sales_instore', 100, null, null)))$$, '42501');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f3');
select pg_temp.expect_error($$select public.bcs_figures_import('a.xlsx', repeat('a', 64), '2026-12-12', '{}', jsonb_build_array(pg_temp.fact('ytd', 'summary', '2026-12-12', '0066', 'net_sales_instore', 100, null, null)))$$, '42501');

-- 3. Validation: only the seven stores, only known measures, windows and sources, no repeats, a real fingerprint.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select pg_temp.expect_error($$select public.bcs_figures_import('a.xlsx', repeat('a', 64), '2026-12-12', '{}', jsonb_build_array(pg_temp.fact('ytd', 'summary', '2026-12-12', '0123', 'net_sales_instore', 100, null, null)))$$, '22023');
select pg_temp.expect_error($$select public.bcs_figures_import('a.xlsx', repeat('a', 64), '2026-12-12', '{}', jsonb_build_array(pg_temp.fact('ytd', 'summary', '2026-12-12', '0066', 'made_up', 100, null, null)))$$, '22023');
select pg_temp.expect_error($$select public.bcs_figures_import('a.xlsx', repeat('a', 64), '2026-12-12', '{}', jsonb_build_array(pg_temp.fact('month', 'summary', '2026-12-12', '0066', 'labor', 100, null, null)))$$, '22023');
select pg_temp.expect_error($$select public.bcs_figures_import('a.xlsx', repeat('a', 64), '2026-12-12', '{}', jsonb_build_array(pg_temp.fact('ytd', 'daily_data', '2026-12-12', '0066', 'labor', 100, null, null)))$$, '22023');
select pg_temp.expect_error($$select public.bcs_figures_import('a.xlsx', repeat('a', 64), '2026-12-12', '{}', jsonb_build_array(pg_temp.fact('ytd', 'summary', '2026-12-12', '0066', 'labor', null, null, null)))$$, '22023');
select pg_temp.expect_error($$select public.bcs_figures_import('a.xlsx', repeat('a', 64), '2026-12-12', '{}', jsonb_build_array(pg_temp.fact('ytd', 'summary', '2026-12-12', '0066', 'labor', 1, null, null), pg_temp.fact('ytd', 'summary', '2026-12-12', '0066', 'labor', 2, null, null)))$$, '22023');
select pg_temp.expect_error($$select public.bcs_figures_import('a.xlsx', 'nothex', '2026-12-12', '{}', jsonb_build_array(pg_temp.fact('ytd', 'summary', '2026-12-12', '0066', 'labor', 1, null, null)))$$, '22023');
select pg_temp.expect_error($$select public.bcs_figures_import('a.xlsx', repeat('a', 64), '2026-12-12', '{}', '[]')$$, '22023');
do $$ begin if exists (select 1 from public.bcs_figures_dates()) then raise exception 'a refused import left rows behind'; end if; end $$;

-- 4. An import with a pending 2025 (NULL), then reads.
do $$
declare r jsonb;
begin
  r := public.bcs_figures_import('BCS_Daily_Summary.xlsx', repeat('a', 64), '2026-12-12', array['NE Somewhere'], jsonb_build_array(
    pg_temp.fact('ytd', 'summary', '2026-12-12', '0066', 'net_sales_instore', 1000, null, null),
    pg_temp.fact('ptd', 'summary', '2026-12-12', '0066', 'net_sales_instore', 300, 280, 0.0714),
    pg_temp.fact('day', 'summary', '2026-12-12', '0066', 'net_sales_instore', 50, 40, 0.25)));
  if r ->> 'status' <> 'imported' then raise exception 'expected imported, got %', r; end if;
  -- The same file again changes nothing.
  r := public.bcs_figures_import('again.xlsx', repeat('a', 64), '2026-12-12', '{}', jsonb_build_array(pg_temp.fact('ytd', 'summary', '2026-12-12', '0066', 'net_sales_instore', 9, null, null)));
  if r ->> 'status' <> 'duplicate' then raise exception 'expected duplicate, got %', r; end if;
end $$;

-- 5. Readers: a reporting viewer sees the figures (2025 still NULL), a meeting-only person sees nothing.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f2');
do $$
declare v numeric; p numeric;
begin
  select current_value, prior_value into v, p from public.bcs_figures_read(null) where "window" = 'ytd' and store_number = '0066' and metric_code = 'net_sales_instore';
  if v is distinct from 1000 or p is not null then raise exception 'ytd read wrong: % %', v, p; end if;
  if (select count(*) from public.bcs_figures_dates()) <> 1 then raise exception 'expected one date'; end if;
  if (select windows from public.bcs_figures_dates()) <> array['day', 'ptd', 'ytd'] then raise exception 'windows wrong'; end if;
  if (select skipped from public.bcs_figures_imports() limit 1) <> array['NE Somewhere'] then raise exception 'skipped list wrong'; end if;
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f3');
do $$ begin
  if exists (select 1 from public.bcs_figures_read(null)) or exists (select 1 from public.bcs_figures_dates()) or exists (select 1 from public.bcs_figures_imports()) then
    raise exception 'a meeting-only person read BCS figures';
  end if;
end $$;

-- 6. A later daily_data row for the same day does not replace the summary row; a later summary import does.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select public.bcs_figures_import('Consolidated.xlsx', repeat('b', 64), '2026-12-12', '{}', jsonb_build_array(
  pg_temp.fact('day', 'daily_data', '2026-12-12', '0066', 'net_sales_instore', 51, null, null),
  pg_temp.fact('day', 'daily_data', '2026-12-11', '0066', 'net_sales_instore', 60, null, null)));
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f2');
do $$ begin
  if (select current_value from public.bcs_figures_read('2026-12-12') where "window" = 'day' and store_number = '0066') <> 50 then raise exception 'summary should win over daily_data'; end if;
  if (select current_value from public.bcs_figures_read('2026-12-11') where "window" = 'day' and store_number = '0066') <> 60 then raise exception 'daily_data day missing'; end if;
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select public.bcs_figures_import('newer.xlsx', repeat('c', 64), '2026-12-12', '{}', jsonb_build_array(pg_temp.fact('ytd', 'summary', '2026-12-12', '0066', 'net_sales_instore', 1001, 990, 0.0111)));
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f2');
do $$ begin
  if (select prior_value from public.bcs_figures_read('2026-12-12') where "window" = 'ytd' and store_number = '0066') <> 990 then raise exception 'the newer import should win'; end if;
end $$;

-- 7. Signed out: no execute.
reset role;
set role anon;
select pg_temp.expect_error($$select * from public.bcs_figures_read(null)$$, '42501');
select pg_temp.expect_error($$select public.bcs_figures_import('a', repeat('d', 64), '2026-12-12', '{}', '[]')$$, '42501');
reset role;
