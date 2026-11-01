-- DRAFT (not applied). Reporting ingest, part 3 of 3: the read functions the Reporting tab and Home will call.
--
-- People never touch the tables: no table privilege exists for anon or authenticated. Each function is SECURITY DEFINER
-- (search_path = ''), reached through the public.reporting_read_* wrappers at the bottom, and returns rows only when app.has_role('reporting_viewer') is
-- true for the signed-in person (hub_admin implies it; nobody else holds it yet, D4). A person without the role gets
-- zero rows, not an error. Salon names come from Salon Details (salon.salons); only mapped salons ever have facts.
-- Summary groups (All Salons ...) are per-salon AVERAGES with the salon count, never totals.

-- Latest state per family: enabled, newest successful report and its date, failures.
create function reporting.read_status()
returns table (family text, label text, enabled boolean, last_success_at timestamptz, as_of date,
               rows_written integer, rejected_salons integer, skipped_blank_company integer, last_failure_reason text, last_failure_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select s.family, s.label, s.enabled, ls.finished_at, ls.as_of, ls.rows_written,
         (select count(distinct r.identifier)::int from reporting.rejected_rows r where r.ingestion_id = ls.id), ls.skipped_blank_company,
         lf.failure_reason, lf.finished_at
  from reporting.sources s
  left join lateral (select i.* from reporting.ingestions i
                     where i.family = s.family and i.status in ('succeeded', 'succeeded_with_rejections')
                     order by i.as_of desc, i.finished_at desc limit 1) ls on true
  left join lateral (select i.* from reporting.ingestions i
                     where i.family = s.family and i.status = 'failed'
                     order by i.finished_at desc limit 1) lf on true
  where (select app.has_role('reporting_viewer'))
  order by s.family;
$$;

-- Report dates (newest first) a family has live data for, for the date picker.
create function reporting.read_report_dates(p_family text)
returns table (as_of date)
language sql stable security definer set search_path = ''
as $$
  select d.as_of from (
    select distinct i.as_of from reporting.ingestions i
    where i.family = p_family and i.status in ('succeeded', 'succeeded_with_rejections')
  ) d
  where (select app.has_role('reporting_viewer'))
  order by d.as_of desc
  limit 120;
$$;

-- The unmapped salons of the report that is shown for a date (names/numbers and row counts only).
create function reporting.read_rejections(p_family text, p_as_of date)
returns table (identifier text, row_count integer)
language sql stable security definer set search_path = ''
as $$
  select r.identifier, r.row_count
  from reporting.rejected_rows r
  where r.ingestion_id = (select i.id from reporting.ingestions i
                          where i.family = p_family and i.as_of = p_as_of
                            and i.status in ('succeeded', 'succeeded_with_rejections')
                          order by i.finished_at desc limit 1)
    and (select app.has_role('reporting_viewer'))
  order by r.identifier;
$$;

-- Comp Report facts for one period end (default: the newest with live data).
create function reporting.read_comp(p_period_end date default null)
returns table (salon_code text, salon_name text, company text, sheet text, period_end date, metric_code text, basis_year integer,
               value numeric, received_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select f.salon_code, s.name, m.company, f.sheet, f.period_end, f.metric_code, f.basis_year, f.value, fl.received_at
  from reporting.comp_facts f
  join salon.salons s on s.code = f.salon_code
  left join reporting.salon_map m on m.salon_code = f.salon_code
  join reporting.ingestions i on i.id = f.ingestion_id
  join reporting.files fl on fl.id = i.file_id
  where f.superseded_by_ingestion_id is null
    and f.period_end = coalesce(p_period_end, (select max(x.period_end) from reporting.comp_facts x where x.superseded_by_ingestion_id is null))
    and (select app.has_role('reporting_viewer'))
  order by s.name, f.sheet, f.metric_code, f.basis_year;
$$;

create function reporting.read_comp_descriptors(p_period_end date default null)
returns table (salon_code text, period_end date, descriptors jsonb)
language sql stable security definer set search_path = ''
as $$
  select d.salon_code, d.period_end, d.descriptors
  from reporting.comp_descriptors d
  where d.superseded_by_ingestion_id is null
    and d.period_end = coalesce(p_period_end, (select max(x.period_end) from reporting.comp_descriptors x where x.superseded_by_ingestion_id is null))
    and (select app.has_role('reporting_viewer'))
  order by d.salon_code;
$$;

-- Sales Totals facts for one report date (default: newest). Salon rows have salon_code; summary rows have group_code.
create function reporting.read_sales(p_report_date date default null)
returns table (salon_code text, salon_name text, company text, group_code text, salon_count integer, report_date date,
               win text, metric_code text, value numeric, received_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select f.salon_code, s.name, m.company, f.group_code, f.salon_count, f.report_date, f.win, f.metric_code, f.value, fl.received_at
  from reporting.sales_facts f
  left join salon.salons s on s.code = f.salon_code
  left join reporting.salon_map m on m.salon_code = f.salon_code
  join reporting.ingestions i on i.id = f.ingestion_id
  join reporting.files fl on fl.id = i.file_id
  where f.superseded_by_ingestion_id is null
    and f.report_date = coalesce(p_report_date, (select max(x.report_date) from reporting.sales_facts x where x.superseded_by_ingestion_id is null))
    and (select app.has_role('reporting_viewer'))
  order by s.name nulls last, f.group_code, f.win, f.metric_code;
$$;

create function reporting.read_spa(p_report_date date default null)
returns table (salon_code text, salon_name text, company text, report_date date, metric_code text, value numeric, received_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select f.salon_code, s.name, m.company, f.report_date, f.metric_code, f.value, fl.received_at
  from reporting.spa_facts f
  join salon.salons s on s.code = f.salon_code
  left join reporting.salon_map m on m.salon_code = f.salon_code
  join reporting.ingestions i on i.id = f.ingestion_id
  join reporting.files fl on fl.id = i.file_id
  where f.superseded_by_ingestion_id is null
    and f.report_date = coalesce(p_report_date, (select max(x.report_date) from reporting.spa_facts x where x.superseded_by_ingestion_id is null))
    and (select app.has_role('reporting_viewer'))
  order by s.name, f.metric_code;
$$;

-- The `reporting` schema is NOT exposed through the project's API (same as app, salon and l10), so the pages cannot call
-- reporting.read_* through supabase.rpc(). They call these public wrappers, exactly as L10 uses public.l10_*. Each wrapper is
-- SECURITY DEFINER with an empty search_path, granted to `authenticated` only, and the role gate still runs inside the
-- reporting.* function it calls. The reporting.* functions themselves are executable by nobody but their owner.
create function public.reporting_read_status()
returns table (family text, label text, enabled boolean, last_success_at timestamptz, as_of date,
               rows_written integer, rejected_salons integer, skipped_blank_company integer, last_failure_reason text, last_failure_at timestamptz)
language sql stable security definer set search_path = ''
as $$ select * from reporting.read_status(); $$;

create function public.reporting_read_report_dates(p_family text)
returns table (as_of date)
language sql stable security definer set search_path = ''
as $$ select * from reporting.read_report_dates(p_family); $$;

create function public.reporting_read_rejections(p_family text, p_as_of date)
returns table (identifier text, row_count integer)
language sql stable security definer set search_path = ''
as $$ select * from reporting.read_rejections(p_family, p_as_of); $$;

create function public.reporting_read_comp(p_period_end date default null)
returns table (salon_code text, salon_name text, company text, sheet text, period_end date, metric_code text, basis_year integer,
               value numeric, received_at timestamptz)
language sql stable security definer set search_path = ''
as $$ select * from reporting.read_comp(p_period_end); $$;

create function public.reporting_read_comp_descriptors(p_period_end date default null)
returns table (salon_code text, period_end date, descriptors jsonb)
language sql stable security definer set search_path = ''
as $$ select * from reporting.read_comp_descriptors(p_period_end); $$;

create function public.reporting_read_sales(p_report_date date default null)
returns table (salon_code text, salon_name text, company text, group_code text, salon_count integer, report_date date,
               win text, metric_code text, value numeric, received_at timestamptz)
language sql stable security definer set search_path = ''
as $$ select * from reporting.read_sales(p_report_date); $$;

create function public.reporting_read_spa(p_report_date date default null)
returns table (salon_code text, salon_name text, company text, report_date date, metric_code text, value numeric, received_at timestamptz)
language sql stable security definer set search_path = ''
as $$ select * from reporting.read_spa(p_report_date); $$;

-- Rights. No `grant usage on schema reporting to authenticated`: not needed, because the wrappers are definers.
do $$
declare fn text;
begin
  foreach fn in array array[
    'read_status()', 'read_report_dates(text)', 'read_rejections(text, date)',
    'read_comp(date)', 'read_comp_descriptors(date)', 'read_sales(date)', 'read_spa(date)']
  loop
    execute format('revoke all on function reporting.%s from public, anon, authenticated, service_role, reporting_ingest', fn);
    execute format('revoke all on function public.reporting_%s from public, anon, service_role, reporting_ingest', fn);
    execute format('grant execute on function public.reporting_%s to authenticated', fn);
  end loop;
end $$;
