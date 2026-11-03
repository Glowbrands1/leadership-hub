-- DRAFT. NOT APPLIED. One-time backfill of Ask Sunny's Comp Report history into the hub's reporting.comp_facts.
-- READ-ONLY on the Ask Sunny side: every statement here is a SELECT. Nothing here writes anywhere.
-- Plan and how to run it: docs/reporting-backfill-from-sunny.md.
--
-- Sunny tables used (public schema of the Ask Sunny project): comp_sales_facts, salons, report_periods, report_metrics.
-- Only LIVE facts (superseded_by_ingestion_id is null). Nothing is guessed: a row is sent only when its salon is one of the 15 approved
-- salons, its sheet is one of the three known sheets, its metric code is in the hub's reviewed vocabulary, its value is present and its
-- basis year is null or a plausible year. Everything else is counted by REPORT B below and is NOT sent.
--
-- Sheet keys (the same ones the hub's parsers use): 'CompReport(MTD) vs 2024' -> mtd, 'CompReport(MTD)' -> rolling, 'CompReport(YTD)' -> ytd.

-- ===== BEGIN PAYLOAD QUERY =====
-- One row per (report date, sheet): the exact jsonb that reporting.ingest_report(jsonb) takes. The file hash is a deterministic stand-in
-- (sha256 of 'sunny-backfill|v1|<period_end>|<sheet>'), so re-running the backfill is idempotent (the second run answers already_ingested),
-- and a REAL later email for the same date and sheet supersedes (marks, never deletes) the backfilled rows.
with approved(salon_number) as (values ('0306'),('0307'),('0309'),('0310'),('0311'),('0312'),('0313'),('0314'),('0394'),('0410'),('0462'),('0463'),('0468'),('0476'),('0495')),
hub_codes(code) as (values
    ('otc_revenue'),
    ('eft_revenue'),
    ('total_revenue'),
    ('uv_tans'),
    ('sunless_tans'),
    ('spa_sessions'),
    ('unique_tanners'),
    ('total_tans'),
    ('otc_revenue_pct_change'),
    ('eft_revenue_pct_change'),
    ('total_revenue_pct_change'),
    ('uv_tans_pct_change'),
    ('sunless_tans_pct_change'),
    ('spa_sessions_pct_change'),
    ('unique_tanners_pct_change'),
    ('total_tans_pct_change'),
    ('total_revenue_last_3m_current'),
    ('total_revenue_last_3m_prior'),
    ('total_revenue_last_3m_pct_change'),
    ('total_revenue_last_6m_current'),
    ('total_revenue_last_6m_prior'),
    ('total_revenue_last_6m_pct_change'),
    ('total_revenue_last_9m_current'),
    ('total_revenue_last_9m_prior'),
    ('total_revenue_last_9m_pct_change'),
    ('total_revenue_last_12m_current'),
    ('total_revenue_last_12m_prior'),
    ('total_revenue_last_12m_pct_change'),
    ('total_tans_last_3m_current'),
    ('total_tans_last_3m_prior'),
    ('total_tans_last_3m_pct_change'),
    ('total_tans_last_6m_current'),
    ('total_tans_last_6m_prior'),
    ('total_tans_last_6m_pct_change'),
    ('total_tans_last_9m_current'),
    ('total_tans_last_9m_prior'),
    ('total_tans_last_9m_pct_change'),
    ('total_tans_last_12m_current'),
    ('total_tans_last_12m_prior'),
    ('total_tans_last_12m_pct_change')
),
-- Descriptors (rank, quintile, DMA ...) from Sunny's salon_period_attributes for month-to-date periods, ONLY the keys the hub's ingest allows.
-- district and region are NOT sent: in the source they hold a manager's personal name (decision D7). They ride with the 'rolling' payload of
-- each date (every month-to-date date has one), exactly once per date.
descs as (
  select p.period_end,
         jsonb_agg(jsonb_build_object('salon_number', s.salon_number, 'values', jsonb_strip_nulls(jsonb_build_object(
           'company', a.company, 'ownership', a.ownership_group, 'dma', a.dma, 'pricing_plan', a.pricing_plan, 'comp_flag', a.is_comp_salon,
           'spa_pieces', a.spa_pieces, 'spa_install_date', a.spa_install_date::text, 'quintile_group', a.quintile_group,
           'revenue_rank', a.revenue_rank, 'salon_age', a.salon_age_years, 'avg_client_age', a.avg_client_age,
           'market_consolidation', a.market_consolidation, 'nearest_competitor_distance', a.nearest_competitor_distance)))
           order by s.salon_number) as descriptors
  from salon_period_attributes a
  join salons s on s.id = a.salon_id
  join report_periods p on p.id = a.period_id
  where a.superseded_by_ingestion_id is null and p.grain = 'mtd' and s.salon_number in (select salon_number from approved)
  group by p.period_end
),
live as (
  select s.salon_number, m.code as metric, f.basis_year, f.value, f.source_sheet, p.period_end,
         case f.source_sheet when 'CompReport(MTD) vs 2024' then 'mtd' when 'CompReport(MTD)' then 'rolling' when 'CompReport(YTD)' then 'ytd' end as sheet
  from comp_sales_facts f
  join salons s on s.id = f.salon_id
  join report_periods p on p.id = f.period_id
  join report_metrics m on m.id = f.metric_id
  where f.superseded_by_ingestion_id is null
),
sendable as (
  select * from live
  where sheet is not null
    and salon_number in (select salon_number from approved)
    and metric in (select code from hub_codes)
    and value is not null
    and (basis_year is null or basis_year between 1990 and 2100)
)
select period_end, sheet, count(*) as row_count,
       jsonb_build_object(
         'family', 'comp_report',
         'parser_key', 'sunny_backfill',
         'parser_version', '1',
         'sha256', encode(sha256(convert_to('sunny-backfill|v1|' || period_end::text || '|' || sheet, 'utf8')), 'hex'),
         'message_id', null,
         'delivery_id', 'backfill-v1',
         'sender', 'sunny-backfill',
         'received_at', now(),
         'size_bytes', 1,
         'as_of', period_end,
         'fingerprint', 'sunny-backfill-v1',
         'warnings', '[]'::jsonb,
         'rows', jsonb_agg(jsonb_build_object('salon_number', salon_number, 'metric', metric, 'basis_year', basis_year, 'window', sheet, 'value', value)
                           order by salon_number, metric, basis_year nulls first),
         'descriptors', case when sheet = 'rolling' then coalesce((select d.descriptors from descs d where d.period_end = sendable.period_end), '[]'::jsonb) else '[]'::jsonb end
       ) as payload
from sendable
group by period_end, sheet
order by sheet, period_end;
-- ===== END PAYLOAD QUERY =====

-- ===== REPORT A (read-only, counts only, no figures): what will be sent, per sheet and report date =====
-- select sheet, period_end, row_count from (<the payload query above>) q order by sheet, period_end;

-- ===== REPORT B (read-only): what does NOT map. Run it; the answer must be understood before anything is applied. =====
-- with approved(salon_number) as (values ('0306'),('0307'),('0309'),('0310'),('0311'),('0312'),('0313'),('0314'),('0394'),('0410'),('0462'),('0463'),('0468'),('0476'),('0495')),
--      hub_codes(code) as (values ('otc_revenue'), ('eft_revenue'), ('total_revenue'), ('uv_tans'), ('sunless_tans'), ('spa_sessions'), ('unique_tanners'), ('total_tans'), ('otc_revenue_pct_change'), ('eft_revenue_pct_change'), ('total_revenue_pct_change'), ('uv_tans_pct_change'), ('sunless_tans_pct_change'), ('spa_sessions_pct_change'), ('unique_tanners_pct_change'), ('total_tans_pct_change'), ('total_revenue_last_3m_current'), ('total_revenue_last_3m_prior'), ('total_revenue_last_3m_pct_change'), ('total_revenue_last_6m_current'), ('total_revenue_last_6m_prior'), ('total_revenue_last_6m_pct_change'), ('total_revenue_last_9m_current'), ('total_revenue_last_9m_prior'), ('total_revenue_last_9m_pct_change'), ('total_revenue_last_12m_current'), ('total_revenue_last_12m_prior'), ('total_revenue_last_12m_pct_change'), ('total_tans_last_3m_current'), ('total_tans_last_3m_prior'), ('total_tans_last_3m_pct_change'), ('total_tans_last_6m_current'), ('total_tans_last_6m_prior'), ('total_tans_last_6m_pct_change'), ('total_tans_last_9m_current'), ('total_tans_last_9m_prior'), ('total_tans_last_9m_pct_change'), ('total_tans_last_12m_current'), ('total_tans_last_12m_prior'), ('total_tans_last_12m_pct_change')),
--      live as (select s.salon_number, m.code as metric, f.basis_year, f.value, f.source_sheet, p.period_end
--               from comp_sales_facts f join salons s on s.id = f.salon_id join report_periods p on p.id = f.period_id
--               join report_metrics m on m.id = f.metric_id where f.superseded_by_ingestion_id is null)
-- select 'sheet not mapped' as reason, source_sheet as detail, count(*) from live where source_sheet not in ('CompReport(MTD) vs 2024','CompReport(MTD)','CompReport(YTD)') group by 1,2
-- union all select 'salon not approved', salon_number, count(*) from live where salon_number not in (select salon_number from approved) group by 1,2
-- union all select 'metric code not in the hub vocabulary', metric, count(*) from live where metric not in (select code from hub_codes) group by 1,2
-- union all select 'value missing', source_sheet, count(*) from live where value is null group by 1,2
-- union all select 'basis year implausible', basis_year::text, count(*) from live where basis_year is not null and basis_year not between 1990 and 2100 group by 1,2
-- order by 1,2;   -- no rows = everything maps

-- ===== REPORT C (read-only): YTD current vs last year for total revenue and its % change, per report date =====
-- select p.period_end,
--        count(distinct s.salon_number) filter (where m.code = 'total_revenue' and f.basis_year = 2026) as total_revenue_current_salons,
--        count(distinct s.salon_number) filter (where m.code = 'total_revenue' and f.basis_year = 2025) as total_revenue_last_year_salons,
--        count(distinct s.salon_number) filter (where m.code = 'total_revenue_pct_change' and f.basis_year = 2025) as pct_change_vs_2025_salons
-- from comp_sales_facts f join salons s on s.id = f.salon_id join report_periods p on p.id = f.period_id join report_metrics m on m.id = f.metric_id
-- where f.superseded_by_ingestion_id is null and f.source_sheet = 'CompReport(YTD)' group by p.period_end order by 1;
