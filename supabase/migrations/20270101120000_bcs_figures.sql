-- Applied to the Leadership Hub project on 2026-12-14 (the owner asked), as migration `bcs_figures`. Buff City Soap figures on Financials: the BCS Daily Summary and BCS Consolidated workbooks, uploaded by a
-- hub admin from Financials (Import BCS reports). Forward-only and additive: nothing outside the new `bcs_figures` schema changes.
--
--  * Only the seven Bowen / Midwest Soap Makers stores the Hub shows (bcs_figures.stores). A row for any other store is refused here,
--    and the app's parser already leaves such stores out and lists them.
--  * One fact per (import, window, through date, store, metric): this year's value, the 2025 value and the report's own % change.
--    A missing 2025 figure is stored as NULL (the page says "pending"); nothing is ever worked out or filled in.
--  * Windows: 'day' (one business day), 'wtd' (week to date), 'ptd' (fiscal period to date), 'ytd' (fiscal year to date).
--    Source: 'summary' (a Daily / WTD / PTD / YTD sheet, which carries 2025) or 'daily_data' (the Consolidated pack's row-per-store-day
--    sheet, 2026 only). When both exist for the same day, the summary row is read; otherwise the newest import wins.
--  * Who: reading needs reporting_viewer (hub_admin implies it), the same rule as Sun Tan City's Comp Report. Importing needs hub_admin.
--    Every table has row level security on and no grant to anon or authenticated: people go through the functions below only.
--  * No file bytes are stored: only the file name, its SHA-256 and who imported it when.

create schema if not exists bcs_figures;
revoke all on schema bcs_figures from public, anon, authenticated;
grant usage on schema bcs_figures to service_role;

-- 1. The seven stores (number as BCS writes it, and the name the Hub shows) ----------------------------------------
create table bcs_figures.stores (
  store_number text primary key check (store_number ~ '^[0-9]{4}$'),
  name         text not null check (length(name) between 1 and 80),
  sort_order   integer not null unique
);
insert into bcs_figures.stores (store_number, name, sort_order) values
  ('0066', 'Kearney', 1),
  ('0067', 'Bellevue', 2),
  ('0219', 'Lee''s Summit', 3),
  ('0225', 'Sioux Falls', 4),
  ('0236', 'Grand Island', 5),
  ('0264', 'Omaha Dodge', 6),
  ('0309', 'Sioux Falls Dawley Farms', 7);

-- 2. Controlled vocabulary: the app's parser cannot invent a measure (src/lib/bcs/metrics.ts must list the same codes) ------
create table bcs_figures.metrics (
  code  text primary key check (code ~ '^[a-z][a-z0-9_]{1,60}$'),
  label text not null,
  unit  text not null check (unit in ('currency', 'count', 'percent', 'ratio'))
);
insert into bcs_figures.metrics (code, label, unit) values
  ('net_sales_instore', 'Net Sales (In-Store)', 'currency'),
  ('net_sales_sfs', 'Net Sales (SFS)', 'currency'),
  ('net_sales_bopis', 'Net Sales (BOPIS)', 'currency'),
  ('net_sales_total', 'Net Sales (Total)', 'currency'),
  ('labor', 'Labor', 'currency'),
  ('labor_pct', 'Labor %', 'percent'),
  ('transactions_instore', 'Transactions (In-Store)', 'count'),
  ('transactions_total', 'Transactions (Total)', 'count'),
  ('aov_instore', '$ per Transaction (In-Store)', 'currency'),
  ('aov_total', '$ per Transaction (Total)', 'currency'),
  ('items_sold', 'Items Sold', 'count'),
  ('avg_per_item', 'Average $ per Item', 'currency'),
  ('items_per_transaction', 'Items per Transaction', 'ratio'),
  ('addon_sales', 'Add-On Sales', 'currency'),
  ('addon_per_transaction', 'Add-On $ per Transaction', 'currency'),
  ('laundry_sales', 'Laundry Sales', 'currency'),
  ('laundry_pct', 'Laundry Rev %', 'percent'),
  ('laundry_per_transaction', 'Laundry Sales per Transaction', 'currency');

-- 3. Imports (one row per accepted file) and facts -------------------------------------------------------------------
create table bcs_figures.imports (
  id          uuid primary key default gen_random_uuid(),
  sha256      text not null unique check (sha256 ~ '^[0-9a-f]{64}$'),
  file_name   text not null check (length(file_name) between 1 and 200 and file_name !~ '[[:cntrl:]]'),
  as_of       date not null,
  windows     text[] not null,
  stores      integer not null check (stores between 1 and 7),
  facts       integer not null check (facts between 1 and 20000),
  skipped     text[] not null default '{}',
  imported_by uuid,
  imported_at timestamptz not null default now()
);
create index imports_as_of on bcs_figures.imports (as_of desc, imported_at desc);

create table bcs_figures.facts (
  import_id     uuid not null references bcs_figures.imports (id) on delete cascade,
  "window"      text not null check ("window" in ('day', 'wtd', 'ptd', 'ytd')),
  source        text not null check (source in ('summary', 'daily_data')),
  period_start  date,
  period_end    date not null,
  prior_start   date,
  prior_end     date,
  store_number  text not null references bcs_figures.stores (store_number),
  metric_code   text not null references bcs_figures.metrics (code),
  current_value numeric,
  prior_value   numeric,
  pct_change    numeric,
  check (current_value is not null or prior_value is not null),
  check (source = 'summary' or "window" = 'day'),
  primary key (import_id, "window", source, period_end, store_number, metric_code)
);
create index facts_read on bcs_figures.facts (period_end, "window");

alter table bcs_figures.stores enable row level security;
alter table bcs_figures.metrics enable row level security;
alter table bcs_figures.imports enable row level security;
alter table bcs_figures.facts enable row level security;
revoke all on all tables in schema bcs_figures from public, anon, authenticated;
grant all on all tables in schema bcs_figures to service_role;

-- 4. Reads (reporting_viewer; anyone else gets no rows, as with the Comp Report) ---------------------------------------

-- Every through date with figures, newest first, with the windows it has.
create function public.bcs_figures_dates()
returns table (as_of date, windows text[])
language sql
stable
security definer
set search_path = ''
as $$
  select f.period_end, array_agg(distinct f."window" order by f."window")
  from bcs_figures.facts f
  where (select app.has_role('reporting_viewer'))
  group by f.period_end
  order by f.period_end desc
  limit 400;
$$;

-- Every fact for one through date (default: the newest). Per window, store and measure: a summary row before a daily_data row,
-- then the newest import.
create function public.bcs_figures_read(p_as_of date default null)
returns table ("window" text, source text, period_start date, period_end date, prior_start date, prior_end date,
               store_number text, metric_code text, current_value numeric, prior_value numeric, pct_change numeric, imported_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select distinct on (f."window", f.store_number, f.metric_code)
         f."window", f.source, f.period_start, f.period_end, f.prior_start, f.prior_end,
         f.store_number, f.metric_code, f.current_value, f.prior_value, f.pct_change, i.imported_at
  from bcs_figures.facts f
  join bcs_figures.imports i on i.id = f.import_id
  where (select app.has_role('reporting_viewer'))
    and f.period_end = coalesce(p_as_of, (select max(x.period_end) from bcs_figures.facts x))
  order by f."window", f.store_number, f.metric_code, (f.source = 'summary') desc, i.imported_at desc;
$$;

-- The latest imports (file name, through date, windows, skipped stores), for the import panel.
create function public.bcs_figures_imports()
returns table (file_name text, as_of date, windows text[], stores integer, skipped text[], imported_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select i.file_name, i.as_of, i.windows, i.stores, i.skipped, i.imported_at
  from bcs_figures.imports i
  where (select app.has_role('reporting_viewer'))
  order by i.imported_at desc
  limit 10;
$$;

-- 5. Import (hub_admin only) ---------------------------------------------------------------------------------------------
-- p_facts: a JSON array of {window, source, period_start, period_end, prior_start, prior_end, store_number, metric_code,
-- current_value, prior_value, pct_change}. The same file (same SHA-256) twice is answered 'duplicate' and changes nothing.
create function public.bcs_figures_import(p_file_name text, p_sha256 text, p_as_of date, p_skipped text[], p_facts jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  nm text := btrim(coalesce(p_file_name, ''));
  imp uuid;
  n integer;
  bad text;
begin
  if not (select app.has_role('hub_admin')) then
    raise exception 'Only hub admins can import BCS reports' using errcode = '42501';
  end if;
  if nm = '' or length(nm) > 200 or nm ~ '[[:cntrl:]]' then
    raise exception 'The file name is not valid' using errcode = '22023';
  end if;
  if p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception 'The file fingerprint is not valid' using errcode = '22023';
  end if;
  if p_as_of is null then
    raise exception 'The report has no through date' using errcode = '22023';
  end if;
  if p_facts is null or jsonb_typeof(p_facts) <> 'array' then
    raise exception 'No figures were read from the file' using errcode = '22023';
  end if;
  n := jsonb_array_length(p_facts);
  if n < 1 or n > 20000 then
    raise exception 'The file holds % figures; between 1 and 20000 are accepted', n using errcode = '22023';
  end if;
  if coalesce(array_length(p_skipped, 1), 0) > 200 or exists (select 1 from unnest(coalesce(p_skipped, '{}')) s where length(s) > 120) then
    raise exception 'The list of skipped stores is not valid' using errcode = '22023';
  end if;
  if exists (select 1 from bcs_figures.imports i where i.sha256 = p_sha256) then
    return jsonb_build_object('status', 'duplicate');
  end if;

  select e ->> 'store_number' into bad
  from jsonb_array_elements(p_facts) e
  where not exists (select 1 from bcs_figures.stores s where s.store_number = e ->> 'store_number')
  limit 1;
  if found then
    raise exception 'Store % is not one of the seven BCS stores the Hub shows', coalesce(bad, '(blank)') using errcode = '22023';
  end if;
  select e ->> 'metric_code' into bad
  from jsonb_array_elements(p_facts) e
  where not exists (select 1 from bcs_figures.metrics m where m.code = e ->> 'metric_code')
  limit 1;
  if found then
    raise exception 'Unknown measure %', coalesce(bad, '(blank)') using errcode = '22023';
  end if;

  insert into bcs_figures.imports (sha256, file_name, as_of, windows, stores, facts, skipped, imported_by)
  values (
    p_sha256, nm, p_as_of,
    (select array_agg(distinct e ->> 'window' order by e ->> 'window') from jsonb_array_elements(p_facts) e),
    (select count(distinct e ->> 'store_number')::int from jsonb_array_elements(p_facts) e),
    n, coalesce(p_skipped, '{}'), (select auth.uid())
  )
  returning id into imp;

  begin
    insert into bcs_figures.facts (import_id, "window", source, period_start, period_end, prior_start, prior_end,
                                   store_number, metric_code, current_value, prior_value, pct_change)
    select imp, e ->> 'window', e ->> 'source', (e ->> 'period_start')::date, (e ->> 'period_end')::date,
           (e ->> 'prior_start')::date, (e ->> 'prior_end')::date, e ->> 'store_number', e ->> 'metric_code',
           (e ->> 'current_value')::numeric, (e ->> 'prior_value')::numeric, (e ->> 'pct_change')::numeric
    from jsonb_array_elements(p_facts) e;
  exception
    when unique_violation then raise exception 'The file repeats a figure' using errcode = '22023';
    when check_violation or not_null_violation or invalid_datetime_format or invalid_text_representation or datetime_field_overflow then
      raise exception 'A figure in the file is not valid' using errcode = '22023';
  end;
  return jsonb_build_object('status', 'imported', 'facts', n);
end;
$$;

revoke all on function public.bcs_figures_dates() from public, anon;
revoke all on function public.bcs_figures_read(date) from public, anon;
revoke all on function public.bcs_figures_imports() from public, anon;
revoke all on function public.bcs_figures_import(text, text, date, text[], jsonb) from public, anon;
grant execute on function public.bcs_figures_dates() to authenticated;
grant execute on function public.bcs_figures_read(date) to authenticated;
grant execute on function public.bcs_figures_imports() to authenticated;
grant execute on function public.bcs_figures_import(text, text, date, text[], jsonb) to authenticated;
