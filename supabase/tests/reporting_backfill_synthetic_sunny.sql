-- TEST ONLY: a tiny SYNTHETIC stand-in for the Ask Sunny tables the backfill query reads. Invented salons, figures and values.
create table public.salons (id uuid primary key default gen_random_uuid(), salon_number text not null unique);
create table public.report_periods (id uuid primary key default gen_random_uuid(), grain text not null, period_end date not null);
create table public.report_metrics (id uuid primary key default gen_random_uuid(), code text not null unique);
create table public.comp_sales_facts (
  id uuid primary key default gen_random_uuid(), salon_id uuid not null, period_id uuid not null, metric_id uuid not null,
  basis_year integer, value numeric, source_sheet text not null, superseded_by_ingestion_id uuid);
create table public.salon_period_attributes (
  id uuid primary key default gen_random_uuid(), salon_id uuid not null, period_id uuid not null,
  district_label text, region_label text, company text, ownership_group text, dma text, pricing_plan text, is_comp_salon boolean,
  spa_pieces integer, spa_install_date date, quintile_group text, revenue_rank integer, salon_age_years numeric, avg_client_age numeric,
  market_consolidation text, nearest_competitor_distance numeric, superseded_by_ingestion_id uuid);

insert into public.salons (salon_number) values ('0306'), ('0307'), ('0468'), ('0999');   -- 0999 is not an approved salon
insert into public.report_metrics (code) values ('total_revenue'), ('total_revenue_pct_change'), ('total_revenue_last_3m_current'), ('eft_revenue'), ('made_up_code');
insert into public.report_periods (grain, period_end) values ('mtd', '2026-10-25'), ('mtd', '2026-10-31'), ('ytd', '2026-10-31');

-- facts: (salon, period grain+end, metric, basis year, value, sheet)
insert into public.comp_sales_facts (salon_id, period_id, metric_id, basis_year, value, source_sheet)
select s.id, p.id, m.id, v.basis, v.val, v.sheet
from (values
  ('0306','mtd','2026-10-31','total_revenue',2026, 1000.5,'CompReport(MTD)'),
  ('0306','mtd','2026-10-31','total_revenue',2025,  900.25,'CompReport(MTD)'),
  ('0306','mtd','2026-10-31','total_revenue_pct_change',2025, 0.1112,'CompReport(MTD)'),
  ('0306','mtd','2026-10-31','total_revenue_last_3m_current',null, 3000,'CompReport(MTD)'),
  ('0307','mtd','2026-10-31','total_revenue',2026, 2000,'CompReport(MTD)'),
  ('0468','mtd','2026-10-31','total_revenue',2026, 3000,'CompReport(MTD)'),
  ('0306','mtd','2026-10-25','total_revenue',2026, 500,'CompReport(MTD)'),
  ('0306','mtd','2026-10-31','total_revenue',2026, 1000.5,'CompReport(MTD) vs 2024'),
  ('0306','mtd','2026-10-31','total_revenue',2024, 800,'CompReport(MTD) vs 2024'),
  ('0306','mtd','2026-10-31','total_revenue_pct_change',2024, 0.25,'CompReport(MTD) vs 2024'),
  ('0306','ytd','2026-10-31','total_revenue',2026, 9000,'CompReport(YTD)'),
  ('0306','ytd','2026-10-31','total_revenue',2025, 8000,'CompReport(YTD)'),
  ('0306','ytd','2026-10-31','total_revenue_pct_change',2025, 0.125,'CompReport(YTD)'),
  -- rows that must NOT be sent:
  ('0999','mtd','2026-10-31','total_revenue',2026, 1,'CompReport(MTD)'),          -- salon not approved
  ('0306','mtd','2026-10-31','made_up_code',2026, 1,'CompReport(MTD)'),           -- code not in the hub vocabulary
  ('0306','mtd','2026-10-31','eft_revenue',2026, null,'CompReport(MTD)'),         -- value missing
  ('0306','mtd','2026-10-31','eft_revenue',2026, 5,'CompReport(Other)')           -- sheet not mapped
) as v(num, grain, pend, code, basis, val, sheet)
join public.salons s on s.salon_number = v.num
join public.report_periods p on p.grain = v.grain and p.period_end = v.pend::date
join public.report_metrics m on m.code = v.code;
-- a superseded (not live) fact: must not be sent
insert into public.comp_sales_facts (salon_id, period_id, metric_id, basis_year, value, source_sheet, superseded_by_ingestion_id)
select s.id, p.id, m.id, 2026, 123, 'CompReport(MTD)', gen_random_uuid() from public.salons s, public.report_periods p, public.report_metrics m
where s.salon_number = '0306' and p.grain = 'mtd' and p.period_end = '2026-10-31' and m.code = 'total_revenue';

-- attributes for mtd periods (district/region hold invented manager-like names: they must never be sent)
insert into public.salon_period_attributes (salon_id, period_id, district_label, region_label, company, ownership_group, dma, quintile_group, revenue_rank, is_comp_salon, spa_install_date)
select s.id, p.id, 'Fixture, Dana', 'Fixture, Robin', 'JB and Associates', 'Group A', 'Fixture DMA', 'Top 20%', 4, true, '2021-05-17'
from public.salons s, public.report_periods p where s.salon_number in ('0306', '0307') and p.grain = 'mtd' and p.period_end = '2026-10-31';
