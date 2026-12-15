-- Applied to the Leadership Hub project on 2026-12-15 (the owner asked), as migration `bcs_figures_machine_intake`.
--
-- The nightly BCS report build uploads BCS_Finished_Report_YYYY-MM-DD.xlsx to POST /api/reporting/bcs-intake (src/lib/bcs/intake.ts).
-- That route has no signed-in person, so public.bcs_figures_import (which needs app.has_role('hub_admin'), i.e. auth.uid()) refuses
-- it. This adds public.bcs_figures_import_machine: the same validation, duplicate check (same SHA-256 answers 'duplicate') and
-- inserts as bcs_figures_import, without the hub_admin check, executable by service_role ONLY (the route calls it with the Hub's
-- secret key after its own key check). Needs 20270101120000_bcs_figures.sql.
--
--  * bcs_figures.imports gets one new column, import_source ('admin' | 'machine', default 'admin'): every existing row
--    and every row bcs_figures_import writes stays 'admin'. No existing column changes meaning; imported_by is NULL for a
--    machine upload.
--  * bcs_figures_import, the read functions and every existing grant are unchanged.
--  * Two uploads of the same file at the same moment: the second answers 'duplicate' (the unique SHA-256), never an error.
-- Rollback: supabase/rollbacks/20270103120000_bcs_figures_machine_intake_rollback.sql. Tests: supabase/tests/run_bcs_figures_machine_intake_tests.sh

alter table bcs_figures.imports
  add column import_source text not null default 'admin' check (import_source in ('admin', 'machine'));

create function public.bcs_figures_import_machine(p_file_name text, p_sha256 text, p_as_of date, p_skipped text[], p_facts jsonb)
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
  -- The same checks, in the same order, as public.bcs_figures_import (20270101120000), less the hub_admin check.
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

  begin
    insert into bcs_figures.imports (sha256, file_name, as_of, windows, stores, facts, skipped, imported_by, import_source)
    values (
      p_sha256, nm, p_as_of,
      (select array_agg(distinct e ->> 'window' order by e ->> 'window') from jsonb_array_elements(p_facts) e),
      (select count(distinct e ->> 'store_number')::int from jsonb_array_elements(p_facts) e),
      n, coalesce(p_skipped, '{}'), null, 'machine'
    )
    returning id into imp;
  exception
    -- The same file arrived in another call between the check above and this insert.
    when unique_violation then return jsonb_build_object('status', 'duplicate');
  end;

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

revoke all on function public.bcs_figures_import_machine(text, text, date, text[], jsonb) from public, anon, authenticated;
grant execute on function public.bcs_figures_import_machine(text, text, date, text[], jsonb) to service_role;
