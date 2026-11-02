-- DRAFT (not applied). Reporting ingest, part 2 of 3: the limited ingest role and its ONE function (D3).
--
--  * Role `reporting_ingest`: a login role (NOT service_role) that owns nothing, has no table, view, sequence or
--    schema privilege beyond USAGE on schema reporting, and EXECUTE on exactly one function:
--    reporting.ingest_report(jsonb). It cannot read a report, the salon map, roles, Salon Details, L10 or storage.
--  * No password is set here and none ever appears in the repo: after review, the person who applies this sets it
--    in the Supabase dashboard and enters the connection string directly in the hub's Vercel project (Sensitive).
--  * The function is SECURITY DEFINER with search_path = '' and does everything in one transaction: validate the
--    payload, check the family is enabled, resolve salons ONLY through reporting.salon_map / salon_aliases (exact
--    text), write the file, ingestion, facts and rejected rows, supersede a corrected file's older rows.
--  * Its answers are small fixed words and counts (plus the list of unmapped identifiers); no cell content is echoed.
--
-- HOW THE ROUTE REACHES IT (decision D3): a direct Postgres connection as reporting_ingest, NOT PostgREST. The `reporting`
-- schema is not exposed through the project's API (and must not be), so supabase-js/rpc cannot call this function. The route
-- uses a small Postgres client and one environment variable, REPORTING_INGEST_DB_URL (Vercel, Sensitive, Production and Preview
-- values different). Shape of the value, names only: postgresql://reporting_ingest.<PROJECT_REF>:<PASSWORD>@<POOLER_HOST>:<PORT>/postgres?sslmode=require
-- (Supabase pooler username form `<role>.<project ref>`; the transaction pooler port is fine: the function uses only
-- transaction-scoped state: a pg_advisory_xact_lock and an `on commit drop` temp table; the client must not use prepared
-- statements through the transaction pooler). TLS is required (sslmode=require, or verify-full with Supabase's CA).
-- The password is set once in the Supabase dashboard by whoever applies this migration, never in the repo, chat or logs.
--
-- Payload (built by the webhook route after it has parsed the workbook; every field is re-validated here):
--   { family, parser_key, parser_version, sha256, message_id, delivery_id, sender, received_at, size_bytes,
--     as_of (the report date / period end), fingerprint, warnings: [code,...],
--     skipped_blank_company (optional integer: Spa roster salons with no company, counted not stored),
--     rows: [ { salon_number | store_name + company | group, salon_count, metric, basis_year, window, value } ],
--     descriptors: [ { salon_number, values: { dma: ..., ... } } ] }
-- Statuses returned: ingested | ingested_with_rejections | already_ingested | duplicate_message |
--                    family_disabled | rejected (bad payload, nothing written) | failed (recorded, nothing in facts)

-- 1. The role -----------------------------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'reporting_ingest') then
    create role reporting_ingest login nosuperuser nocreatedb nocreaterole noinherit noreplication nobypassrls
      connection limit 5;
  end if;
end $$;
-- (No `alter role ... nosuperuser ... connection limit 5` here: Supabase refuses it for a non-superuser (42501), and CREATE ROLE above already sets
-- every one of those attributes and the connection limit. Found when this was applied to production on 2026-11-02.)
alter role reporting_ingest set statement_timeout = '60s';
alter role reporting_ingest set lock_timeout = '5s';
alter role reporting_ingest set idle_in_transaction_session_timeout = '30s';

-- 2. The function ----------------------------------------------------------------------------------------------
create function reporting.ingest_report(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_family text; v_pkey text; v_pver text; v_sha text; v_msg text; v_delivery text; v_sender text;
  v_received timestamptz; v_size integer; v_asof date; v_fp text;
  v_rows jsonb; v_desc jsonb; v_warn text[]; v_blank integer;
  v_file_id uuid; v_file_family text; v_ing uuid;
  v_enabled boolean;
  v_in int := 0; v_nulls int := 0; v_unmapped int := 0; v_written int := 0; v_super int := 0;
  v_fail text;
  v_allowed_desc constant text[] := array['company', 'ownership', 'dma', 'pricing_plan', 'comp_flag',
    'spa_pieces', 'spa_install_date', 'quintile_group', 'revenue_rank', 'salon_age', 'avg_client_age',
    'market_consolidation', 'nearest_competitor_distance'];
begin
  -- Shape and size first. Anything wrong here writes nothing.
  begin
    if p is null or jsonb_typeof(p) <> 'object' or pg_column_size(p) > 16777216 then
      return jsonb_build_object('status', 'rejected', 'reason', 'bad_payload');
    end if;
    v_family   := p ->> 'family';
    v_pkey     := p ->> 'parser_key';
    v_pver     := p ->> 'parser_version';
    v_sha      := p ->> 'sha256';
    v_msg      := nullif(p ->> 'message_id', '');
    v_delivery := nullif(p ->> 'delivery_id', '');
    v_sender   := nullif(p ->> 'sender', '');
    v_received := (p ->> 'received_at')::timestamptz;
    v_size     := (p ->> 'size_bytes')::integer;
    v_asof     := (p ->> 'as_of')::date;
    v_fp       := nullif(p ->> 'fingerprint', '');
    v_blank    := coalesce(nullif(p ->> 'skipped_blank_company', '')::integer, 0);
    v_rows     := p -> 'rows';
    v_desc     := coalesce(p -> 'descriptors', '[]'::jsonb);
    v_warn     := coalesce(array(select jsonb_array_elements_text(coalesce(p -> 'warnings', '[]'::jsonb))), '{}');
    if v_family is null or v_pkey is null or v_pver is null or v_sha is null or v_received is null
       or v_size is null or v_asof is null or v_rows is null
       or jsonb_typeof(v_rows) <> 'array' or jsonb_array_length(v_rows) > 50000
       or jsonb_typeof(v_desc) <> 'array' or jsonb_array_length(v_desc) > 5000
       or cardinality(v_warn) > 50 or v_blank not between 0 and 100000
       or v_sha !~ '^[0-9a-f]{64}$' or v_pkey !~ '^[a-z0-9_]{1,40}$' or v_pver !~ '^[0-9A-Za-z._-]{1,20}$'
       or v_size not between 1 and 104857600
       or (v_msg is not null and length(v_msg) > 998) or (v_sender is not null and length(v_sender) > 320)
       or (v_delivery is not null and length(v_delivery) > 128) or (v_fp is not null and length(v_fp) > 128)
       or exists (select 1 from unnest(v_warn) w where w !~ '^[a-z_]{1,60}$')
       or exists (select 1 from jsonb_array_elements(v_rows) r
                  where jsonb_typeof(r) <> 'object' or jsonb_typeof(r -> 'value') not in ('number', 'null')) then
      return jsonb_build_object('status', 'rejected', 'reason', 'bad_payload');
    end if;
  exception when others then
    return jsonb_build_object('status', 'rejected', 'reason', 'bad_payload');
  end;

  -- One delivery for a family at a time, so a correction cannot race the file it corrects.
  perform pg_advisory_xact_lock(hashtext('reporting.ingest.' || v_family));

  select s.enabled into v_enabled from reporting.sources s where s.family = v_family;
  if v_enabled is null then
    return jsonb_build_object('status', 'rejected', 'reason', 'bad_payload');
  end if;
  if not v_enabled then
    return jsonb_build_object('status', 'family_disabled');
  end if;

  -- Idempotency. Layer 1: the same file (hash). Layer 2: the same email (message id) with a different file.
  select f.id, f.family into v_file_id, v_file_family from reporting.files f where f.sha256 = v_sha;
  if v_file_id is not null then
    if v_file_family <> v_family then
      return jsonb_build_object('status', 'rejected', 'reason', 'bad_payload');
    end if;
    if exists (select 1 from reporting.ingestions i
               where i.file_id = v_file_id and i.parser_key = v_pkey and i.parser_version = v_pver
                 and i.status in ('succeeded', 'succeeded_with_rejections')) then
      return jsonb_build_object('status', 'already_ingested');
    end if;
    -- A file that failed before may be tried again (a fixed map, a newer parser): the file row is reused.
  else
    if v_msg is not null and exists (select 1 from reporting.files f where f.message_id = v_msg and f.family = v_family) then
      return jsonb_build_object('status', 'duplicate_message');
    end if;
    insert into reporting.files (family, sha256, message_id, sender, received_at, size_bytes)
    values (v_family, v_sha, v_msg, v_sender, v_received, v_size)
    returning id into v_file_id;
  end if;

  insert into reporting.ingestions (file_id, family, parser_key, parser_version, status, as_of, fingerprint, delivery_id, warnings, skipped_blank_company)
  values (v_file_id, v_family, v_pkey, v_pver, 'running', v_asof, v_fp, v_delivery, v_warn, v_blank)
  returning id into v_ing;

  -- Work table. Null values are "n/a" in the report: they are not facts and are dropped here.
  drop table if exists pg_temp._rep_in;
  create temp table _rep_in on commit drop as
    select (t.ordinality)::int as ord,
           nullif(t.r ->> 'salon_number', '') as salon_number,
           nullif(t.r ->> 'store_name', '')   as store_name,
           nullif(t.r ->> 'company', '')      as company,
           nullif(t.r ->> 'group', '')        as grp,
           (t.r ->> 'salon_count')::int       as salon_count,
           t.r ->> 'metric'                   as metric,
           (t.r ->> 'basis_year')::int        as basis_year,
           nullif(t.r ->> 'window', '')       as win,
           (t.r ->> 'value')::numeric         as value,
           null::text                         as salon_code
    from jsonb_array_elements(v_rows) with ordinality as t(r, ordinality);

  select count(*) into v_in from pg_temp._rep_in;
  select count(*) into v_nulls from pg_temp._rep_in where value is null;
  delete from pg_temp._rep_in where value is null;

  v_fail := null;

  -- Structural rules per family.
  if v_family = 'comp_report' then
    if exists (select 1 from pg_temp._rep_in where salon_number is null or store_name is not null or grp is not null
                                              or win is null or win !~ '^[a-z0-9_]{1,24}$'
                                              or (basis_year is not null and basis_year not between 1990 and 2100)) then
      v_fail := 'bad_rows';
    end if;
  elsif v_family = 'sales_totals' then
    if exists (select 1 from pg_temp._rep_in where win is null or win not in ('daily', 'mtd') or basis_year is not null
                 or (grp is null and (store_name is null or company is null or salon_number is not null))
                 or (grp is not null and (grp not in ('all_salons', 'stc_consolidated', 'stc_franchisees')
                                          or salon_count is null or salon_count < 1
                                          or store_name is not null or salon_number is not null))) then
      v_fail := 'bad_rows';
    end if;
  elsif v_family = 'spa_engagement' then
    if exists (select 1 from pg_temp._rep_in where grp is not null or win is not null or basis_year is not null
                 or (salon_number is null and (store_name is null or company is null))) then
      v_fail := 'bad_rows';
    end if;
  else
    v_fail := 'family_not_supported';
  end if;
  if v_fail is null and exists (select 1 from pg_temp._rep_in where length(coalesce(salon_number, store_name, '')) > 120 or length(coalesce(company, '')) > 120) then
    v_fail := 'bad_rows';
  end if;

  -- Metric vocabulary: every metric must exist for this family.
  if v_fail is null and exists (select 1 from pg_temp._rep_in i
                                where not exists (select 1 from reporting.metrics m where m.family = v_family and m.code = i.metric)) then
    v_fail := 'unknown_metric';
  end if;

  -- Resolve salons through the map only (exact text). Number first, then exact alias.
  if v_fail is null then
    update pg_temp._rep_in i set salon_code = m.salon_code
      from reporting.salon_map m
      where m.status = 'active' and i.salon_number is not null and m.sunny_salon_number = i.salon_number;
    update pg_temp._rep_in i set salon_code = m.salon_code
      from reporting.salon_aliases a
      join reporting.salon_map m on m.sunny_salon_number = a.sunny_salon_number and m.status = 'active'
      where i.salon_code is null and i.salon_number is null and i.store_name is not null and a.store_name = i.store_name and a.company = i.company;

    -- Unmapped: recorded by name/number and count, never guessed.
    insert into reporting.rejected_rows (ingestion_id, family, as_of, identifier, row_count)
      select v_ing, v_family, v_asof, left(coalesce(salon_number, store_name || ' (' || company || ')'), 120), count(*)
      from pg_temp._rep_in
      where salon_code is null and grp is null
      group by left(coalesce(salon_number, store_name || ' (' || company || ')'), 120);
    select count(distinct left(coalesce(salon_number, store_name || ' (' || company || ')'), 120)) into v_unmapped
      from pg_temp._rep_in where salon_code is null and grp is null;
    delete from pg_temp._rep_in where salon_code is null and grp is null;

    -- A delivery that places no salon at all is a failure, not an empty period.
    if not exists (select 1 from pg_temp._rep_in where salon_code is not null) then
      v_fail := 'no_mapped_salons';
    end if;
  end if;

  -- Two rows for the same fact in one file is ambiguous: refuse rather than choose.
  if v_fail is null and exists (
       select 1 from pg_temp._rep_in
       group by coalesce(salon_code, ''), coalesce(grp, ''), coalesce(win, ''), coalesce(basis_year, 0), metric
       having count(*) > 1) then
    v_fail := 'duplicate_rows';
  end if;

  -- Descriptors: comp reports only, allow-listed keys only (no manager names), scalar values, no formula starts.
  if v_fail is null and jsonb_array_length(v_desc) > 0 then
    if v_family <> 'comp_report' then
      v_fail := 'bad_descriptor';
    elsif exists (
        select 1 from jsonb_array_elements(v_desc) e
        where jsonb_typeof(e) <> 'object' or jsonb_typeof(e -> 'values') <> 'object' or nullif(e ->> 'salon_number', '') is null
           or exists (
             select 1 from jsonb_each(e -> 'values') kv
             where kv.key <> all (v_allowed_desc)
                or jsonb_typeof(kv.value) not in ('string', 'number', 'boolean', 'null')
                or (jsonb_typeof(kv.value) = 'string' and (length(kv.value #>> '{}') > 80 or (kv.value #>> '{}') ~ '^[=+@\t\r-]')))) then
      v_fail := 'bad_descriptor';
    end if;
  end if;

  if v_fail is not null then
    -- Nothing reaches the fact tables; the failure is recorded (rejected_rows of this attempt are kept for a person).
    update reporting.ingestions
       set status = 'failed', failure_reason = v_fail, rows_in = v_in, rows_rejected = v_unmapped, finished_at = now()
     where id = v_ing;
    return jsonb_build_object('status', 'failed', 'reason', v_fail, 'rows_in', v_in, 'unmapped', v_unmapped);
  end if;

  -- Supersede (mark, never delete) the live rows a corrected file replaces: same family and same report date;
  -- for Comp, the same period end and sheets. A different date or period supersedes nothing.
  if v_family = 'comp_report' then
    update reporting.comp_facts f set superseded_by_ingestion_id = v_ing
      where f.superseded_by_ingestion_id is null and f.period_end = v_asof
        and f.sheet in (select distinct win from pg_temp._rep_in);
    get diagnostics v_super = row_count;
    update reporting.comp_descriptors d set superseded_by_ingestion_id = v_ing
      where d.superseded_by_ingestion_id is null and d.period_end = v_asof and jsonb_array_length(v_desc) > 0;
    insert into reporting.comp_facts (ingestion_id, salon_code, sheet, period_end, metric_code, basis_year, value)
      select v_ing, salon_code, win, v_asof, metric, basis_year, value from pg_temp._rep_in;
    get diagnostics v_written = row_count;
    insert into reporting.comp_descriptors (ingestion_id, salon_code, period_end, descriptors)
      select v_ing, m.salon_code, v_asof, e -> 'values'
      from jsonb_array_elements(v_desc) e
      join reporting.salon_map m on m.sunny_salon_number = e ->> 'salon_number' and m.status = 'active';
  elsif v_family = 'sales_totals' then
    update reporting.sales_facts f set superseded_by_ingestion_id = v_ing
      where f.superseded_by_ingestion_id is null and f.report_date = v_asof;
    get diagnostics v_super = row_count;
    insert into reporting.sales_facts (ingestion_id, salon_code, group_code, salon_count, report_date, win, metric_code, value)
      select v_ing, salon_code, grp, salon_count, v_asof, win, metric, value from pg_temp._rep_in;
    get diagnostics v_written = row_count;
  else
    update reporting.spa_facts f set superseded_by_ingestion_id = v_ing
      where f.superseded_by_ingestion_id is null and f.report_date = v_asof;
    get diagnostics v_super = row_count;
    insert into reporting.spa_facts (ingestion_id, salon_code, report_date, metric_code, value)
      select v_ing, salon_code, v_asof, metric, value from pg_temp._rep_in;
    get diagnostics v_written = row_count;
  end if;

  update reporting.ingestions
     set status = case when v_unmapped > 0 then 'succeeded_with_rejections' else 'succeeded' end,
         rows_in = v_in, rows_written = v_written, rows_rejected = v_unmapped, rows_superseded = v_super,
         finished_at = now()
   where id = v_ing;

  return jsonb_build_object(
    'status', case when v_unmapped > 0 then 'ingested_with_rejections' else 'ingested' end,
    'rows_in', v_in, 'rows_written', v_written, 'rows_null', v_nulls, 'rows_superseded', v_super,
    'unmapped', v_unmapped, 'skipped_blank_company', v_blank,
    'unmapped_names', coalesce((select jsonb_agg(r.identifier order by r.identifier)
                                from reporting.rejected_rows r where r.ingestion_id = v_ing), '[]'::jsonb));
end
$$;

-- 3. Rights: this one function, for this one role. -----------------------------------------------------------------
revoke all on function reporting.ingest_report(jsonb) from public, anon, authenticated, service_role;
grant usage on schema reporting to reporting_ingest;
grant execute on function reporting.ingest_report(jsonb) to reporting_ingest;
