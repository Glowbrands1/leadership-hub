-- DRAFT (not applied). Reporting ingest, part 1 of 3: schema, tables, indexes, RLS, vocabulary, role.
-- Plan: docs/reporting-ingest-plan.md (decisions D1-D11 as approved by Paulyne; D8 and D10 still open).
-- Forward-only and additive: nothing in app, salon, l10 or storage is changed except one new row in app.roles.
--
--  * Schema `reporting`: report files (hash only, never the bytes: D5), one ingestion row per parse attempt, the
--    salon map, controlled metric vocabulary, three fact tables, rejected rows, comp descriptors.
--  * Every table has row level security ENABLED and FORCED and NO grant to anon, authenticated or service_role.
--    People read only through the gated functions of migration 3; the webhook writes only through the one function
--    of migration 2. (RLS applies to the table owner too once forced; each table has one policy for the migrating
--    role, which owns the SECURITY DEFINER functions, so those keep working even where that role lacks BYPASSRLS.)
--  * Roles: reporting_viewer is defined here and granted to nobody (D4: only hub_admin sees Reporting at first;
--    app.has_role already lets hub_admin through).
--  * Salons are matched ONLY through reporting.salon_map / salon_aliases (exact text). No fuzzy matching, ever. Salons of EVERY company
--    are accepted when they are in the map (salon_map.company says which company); an unmapped salon is rejected and listed.
--  * D7: salon-level only. No manager names or per-manager rollups are stored (descriptor keys are a short allow list).

create schema if not exists reporting;
revoke all on schema reporting from public;
alter default privileges in schema reporting revoke all on tables from public, anon, authenticated, service_role;
alter default privileges in schema reporting revoke execute on functions from public, anon, authenticated, service_role;

-- 1. Roles --------------------------------------------------------------------------------------------------
insert into app.roles (role, description) values
  ('reporting_viewer', 'Reads the Reporting tab (Comp Report, Sales Totals, Spa). Defined but not granted to anyone yet; hub_admin implies it.')
on conflict (role) do nothing;

-- 2. Report families ----------------------------------------------------------------------------------------
create table reporting.sources (
  family  text primary key check (family in ('comp_report', 'sales_totals', 'spa_engagement', 'bed_usage', 'spa_wellness')),
  label   text not null,
  enabled boolean not null default false
);
-- D2: the first three families ingest; Bed Usage and Spa Wellness stay off.
insert into reporting.sources (family, label, enabled) values
  ('comp_report',    'Comp Report',    true),
  ('sales_totals',   'Sales Totals',   true),
  ('spa_engagement', 'Spa Engagement', true),
  ('bed_usage',      'Bed Usage',      false),
  ('spa_wellness',   'Spa Wellness',   false);

-- 3. Files and parse attempts (no bytes are stored: only the hash and who/when) ----------------------------
create table reporting.files (
  id          uuid primary key default gen_random_uuid(),
  family      text not null references reporting.sources (family),
  sha256      text not null unique check (sha256 ~ '^[0-9a-f]{64}$'),
  message_id  text check (message_id is null or length(message_id) <= 998),
  sender      text check (sender is null or length(sender) <= 320),
  received_at timestamptz not null,
  size_bytes  integer not null check (size_bytes between 1 and 104857600),
  created_at  timestamptz not null default now(),
  unique (message_id, family)
);

create table reporting.ingestions (
  id             uuid primary key default gen_random_uuid(),
  file_id        uuid not null references reporting.files (id),
  family         text not null references reporting.sources (family),
  parser_key     text not null check (parser_key ~ '^[a-z0-9_]{1,40}$'),
  parser_version text not null check (parser_version ~ '^[0-9A-Za-z._-]{1,20}$'),
  status         text not null check (status in ('running', 'succeeded', 'succeeded_with_rejections', 'failed')),
  as_of          date not null,
  fingerprint    text check (fingerprint is null or length(fingerprint) <= 128),
  delivery_id    text check (delivery_id is null or length(delivery_id) <= 128),
  rows_in        integer not null default 0,
  rows_written   integer not null default 0,
  rows_rejected  integer not null default 0,
  rows_superseded integer not null default 0,
  skipped_blank_company integer not null default 0 check (skipped_blank_company between 0 and 100000),  -- Spa roster salons with no company: skipped, counted, shown as 'not shown'
  warnings       text[] not null default '{}',
  failure_reason text check (failure_reason is null or failure_reason ~ '^[a-z_]{1,40}$'),
  started_at     timestamptz not null default now(),
  finished_at    timestamptz
);
-- One success per (file, parser, version).
create unique index ingestions_one_success on reporting.ingestions (file_id, parser_key, parser_version)
  where status in ('succeeded', 'succeeded_with_rejections');
create index ingestions_family_asof on reporting.ingestions (family, as_of desc, finished_at desc);

-- 4. The salon map (hub_admin maintains it through reviewed SQL; the ingest function can only read it) -------
create table reporting.salon_map (
  sunny_salon_number text primary key check (sunny_salon_number ~ '^[0-9]{3,6}$'),
  salon_code         text not null unique references salon.salons (code),
  region             text,
  company            text check (company is null or length(company) between 1 and 120),  -- operating company; every company's salons are accepted when mapped
  status             text not null default 'active' check (status in ('active', 'inactive')),
  reviewed_by        uuid references auth.users (id) on delete set null,
  reviewed_at        timestamptz,
  note               text
);

-- Exact store names exactly as a name-only report (Sales Totals, Spa) spells them, WITH the company the report names beside the store.
-- Two companies can own stores with the same name ("NE Grand Island"), so the name alone is never enough: a row matches only when
-- BOTH the store name and the company are identical. Never fuzzy. `company` is the text the REPORT writes beside the store (in Sales Totals
-- that column holds the STC group, e.g. 'STC Franchisees'), which need not equal salon_map.company.
create table reporting.salon_aliases (
  company            text not null check (length(company) between 1 and 120),
  store_name         text not null check (length(store_name) between 1 and 120),
  sunny_salon_number text not null references reporting.salon_map (sunny_salon_number) on delete cascade,
  primary key (company, store_name)
);

-- 5. Controlled vocabulary: a parser cannot invent a metric ----------------------------------------------------
create table reporting.metrics (
  family      text not null references reporting.sources (family),
  code        text not null check (code ~ '^[a-z][a-z0-9_]{1,60}$'),
  label       text not null,
  unit        text not null check (unit in ('currency', 'count', 'percent', 'ratio', 'rank')),  -- Sunny's units; percent values are fractions
  aggregation text not null default 'none' check (aggregation in ('none', 'average')),
  primary key (family, code)
);

-- Reconciled with the vendored parsers (src/lib/reporting/vendor/sunny@9879bcd): a contract test extracts this list from this file and
-- compares it with every metric code the parsers can emit, so the two can never drift silently. Units and codes are Sunny's.
insert into reporting.metrics (family, code, label, unit) values
  ('comp_report', 'otc_revenue', 'OTC Revenue', 'currency'),
  ('comp_report', 'eft_revenue', 'EFT Revenue', 'currency'),
  ('comp_report', 'total_revenue', 'Total Revenue', 'currency'),
  ('comp_report', 'uv_tans', 'UV Tans', 'count'),
  ('comp_report', 'sunless_tans', 'Sunless Tans', 'count'),
  ('comp_report', 'spa_sessions', 'Spa Sessions', 'count'),
  ('comp_report', 'unique_tanners', 'Unique Tanners', 'count'),
  ('comp_report', 'total_tans', 'Total Tans', 'count'),
  ('comp_report', 'otc_revenue_pct_change', 'OTC Revenue % change', 'percent'),
  ('comp_report', 'eft_revenue_pct_change', 'EFT Revenue % change', 'percent'),
  ('comp_report', 'total_revenue_pct_change', 'Total Revenue % change', 'percent'),
  ('comp_report', 'uv_tans_pct_change', 'UV Tans % change', 'percent'),
  ('comp_report', 'sunless_tans_pct_change', 'Sunless Tans % change', 'percent'),
  ('comp_report', 'spa_sessions_pct_change', 'Spa Sessions % change', 'percent'),
  ('comp_report', 'unique_tanners_pct_change', 'Unique Tanners % change', 'percent'),
  ('comp_report', 'total_tans_pct_change', 'Total Tans % change', 'percent'),
  ('comp_report', 'total_revenue_last_3m_current', 'Total Revenue, last 3 months', 'currency'),
  ('comp_report', 'total_revenue_last_3m_prior', 'Total Revenue, prior year, last 3 months', 'currency'),
  ('comp_report', 'total_revenue_last_3m_pct_change', 'Total Revenue, last 3 months, % change', 'percent'),
  ('comp_report', 'total_revenue_last_6m_current', 'Total Revenue, last 6 months', 'currency'),
  ('comp_report', 'total_revenue_last_6m_prior', 'Total Revenue, prior year, last 6 months', 'currency'),
  ('comp_report', 'total_revenue_last_6m_pct_change', 'Total Revenue, last 6 months, % change', 'percent'),
  ('comp_report', 'total_revenue_last_9m_current', 'Total Revenue, last 9 months', 'currency'),
  ('comp_report', 'total_revenue_last_9m_prior', 'Total Revenue, prior year, last 9 months', 'currency'),
  ('comp_report', 'total_revenue_last_9m_pct_change', 'Total Revenue, last 9 months, % change', 'percent'),
  ('comp_report', 'total_revenue_last_12m_current', 'Total Revenue, last 12 months', 'currency'),
  ('comp_report', 'total_revenue_last_12m_prior', 'Total Revenue, prior year, last 12 months', 'currency'),
  ('comp_report', 'total_revenue_last_12m_pct_change', 'Total Revenue, last 12 months, % change', 'percent'),
  ('comp_report', 'total_tans_last_3m_current', 'Total Tans, last 3 months', 'count'),
  ('comp_report', 'total_tans_last_3m_prior', 'Total Tans, prior year, last 3 months', 'count'),
  ('comp_report', 'total_tans_last_3m_pct_change', 'Total Tans, last 3 months, % change', 'percent'),
  ('comp_report', 'total_tans_last_6m_current', 'Total Tans, last 6 months', 'count'),
  ('comp_report', 'total_tans_last_6m_prior', 'Total Tans, prior year, last 6 months', 'count'),
  ('comp_report', 'total_tans_last_6m_pct_change', 'Total Tans, last 6 months, % change', 'percent'),
  ('comp_report', 'total_tans_last_9m_current', 'Total Tans, last 9 months', 'count'),
  ('comp_report', 'total_tans_last_9m_prior', 'Total Tans, prior year, last 9 months', 'count'),
  ('comp_report', 'total_tans_last_9m_pct_change', 'Total Tans, last 9 months, % change', 'percent'),
  ('comp_report', 'total_tans_last_12m_current', 'Total Tans, last 12 months', 'count'),
  ('comp_report', 'total_tans_last_12m_prior', 'Total Tans, prior year, last 12 months', 'count'),
  ('comp_report', 'total_tans_last_12m_pct_change', 'Total Tans, last 12 months, % change', 'percent'),
  ('sales_totals', 'grand_total', 'Grand Total', 'currency'),
  ('sales_totals', 'ppta', 'PPTA', 'currency'),
  ('sales_totals', 'tans', 'Tans', 'count'),
  ('sales_totals', 'efts', 'EFTs', 'count'),
  ('sales_totals', 'new_customers', 'New Customers', 'count'),
  ('sales_totals', 'sunless_sessions', 'Sunless Sessions', 'count'),
  ('spa_engagement', 'spa_sessions', 'Spa Sessions', 'count'),
  ('spa_engagement', 'total_unique_tanners', 'Total Unique Tanners', 'count'),
  ('spa_engagement', 'unique_spa_tanners', 'Unique Spa Tanners', 'count'),
  ('spa_engagement', 'spa_beds', 'Spa Beds', 'count'),
  ('spa_engagement', 'spa_per_unique_pct', 'Spa Per Unique %', 'percent'),
  ('spa_engagement', 'spa_sessions_per_bed', 'Spa Sessions per Bed', 'ratio'),
  ('spa_engagement', 'spa_sessions_per_unique_per_bed', 'Spa Sessions per Unique Tanner per Spa Bed', 'ratio'),
  ('spa_engagement', 'unique_spa_tanner_pct', 'Unique Spa Tanner %', 'percent'),
  ('spa_engagement', 'rank_spa_sessions_per_bed', 'Rank: Spa Sessions per Bed', 'rank'),
  ('spa_engagement', 'rank_spa_sessions_per_unique_per_bed', 'Rank: Spa Sessions per Unique per Bed', 'rank'),
  ('spa_engagement', 'rank_unique_spa_tanner_pct', 'Rank: Unique Spa Tanner %', 'rank');

-- 6. Facts. "Live" rows have superseded_by_ingestion_id null; a corrected file for the same period/date supersedes
--    (marks) the old rows, nothing is ever deleted. ---------------------------------------------------------------
create table reporting.comp_facts (
  ingestion_id               uuid not null references reporting.ingestions (id),
  superseded_by_ingestion_id uuid references reporting.ingestions (id),
  family                     text not null default 'comp_report' check (family = 'comp_report'),
  salon_code                 text not null references reporting.salon_map (salon_code) on delete restrict,
  sheet                      text not null check (sheet ~ '^[a-z0-9_]{1,24}$'),   -- mtd, ytd, rolling_...
  period_end                 date not null,
  metric_code                text not null,
  basis_year                 integer check (basis_year is null or basis_year between 1990 and 2100),  -- the year a figure describes (for a % change, the year compared against); null for rolling windows
  value                      numeric not null check (abs(value) < 1e12),
  foreign key (family, metric_code) references reporting.metrics (family, code)
);
create unique index comp_facts_live on reporting.comp_facts (salon_code, sheet, period_end, metric_code, coalesce(basis_year, 0))
  where superseded_by_ingestion_id is null;
create index comp_facts_by_period on reporting.comp_facts (period_end) where superseded_by_ingestion_id is null;

-- Descriptors (DMA, pricing plan, spa pieces ...) per salon and period. The source's district and region fields hold a manager's
-- personal name, so they are NOT stored (D7).
create table reporting.comp_descriptors (
  ingestion_id               uuid not null references reporting.ingestions (id),
  superseded_by_ingestion_id uuid references reporting.ingestions (id),
  salon_code                 text not null references reporting.salon_map (salon_code) on delete restrict,
  period_end                 date not null,
  descriptors                jsonb not null check (jsonb_typeof(descriptors) = 'object' and pg_column_size(descriptors) < 4096)
);
create unique index comp_descriptors_live on reporting.comp_descriptors (salon_code, period_end)
  where superseded_by_ingestion_id is null;

-- Sales Totals: one snapshot per report date; windows are daily (shown as Previous Day) and mtd. Summary groups (All Salons ...)
-- hold per-salon AVERAGES with the number of salons, never totals; they have no salon_code.
create table reporting.sales_facts (
  ingestion_id               uuid not null references reporting.ingestions (id),
  superseded_by_ingestion_id uuid references reporting.ingestions (id),
  family                     text not null default 'sales_totals' check (family = 'sales_totals'),
  salon_code                 text references reporting.salon_map (salon_code) on delete restrict,
  group_code                 text check (group_code in ('all_salons', 'stc_consolidated', 'stc_franchisees')),
  salon_count                integer check (salon_count is null or salon_count > 0),
  report_date                date not null,
  win                        text not null check (win in ('daily', 'mtd')),
  metric_code                text not null,
  value                      numeric not null check (abs(value) < 1e12),
  check ((salon_code is not null) <> (group_code is not null)),
  check (group_code is null or salon_count is not null),
  foreign key (family, metric_code) references reporting.metrics (family, code)
);
create unique index sales_facts_live on reporting.sales_facts
  (coalesce(salon_code, ''), coalesce(group_code, ''), report_date, win, metric_code)
  where superseded_by_ingestion_id is null;
create index sales_facts_by_date on reporting.sales_facts (report_date) where superseded_by_ingestion_id is null;

create table reporting.spa_facts (
  ingestion_id               uuid not null references reporting.ingestions (id),
  superseded_by_ingestion_id uuid references reporting.ingestions (id),
  family                     text not null default 'spa_engagement' check (family = 'spa_engagement'),
  salon_code                 text not null references reporting.salon_map (salon_code) on delete restrict,
  report_date                date not null,
  metric_code                text not null,
  value                      numeric not null check (abs(value) < 1e12),
  foreign key (family, metric_code) references reporting.metrics (family, code)
);
create unique index spa_facts_live on reporting.spa_facts (salon_code, report_date, metric_code)
  where superseded_by_ingestion_id is null;
create index spa_facts_by_date on reporting.spa_facts (report_date) where superseded_by_ingestion_id is null;

-- Rows a delivery could not place: names/numbers and counts only, never figures. A person fixes the map.
create table reporting.rejected_rows (
  id           bigint generated always as identity primary key,
  ingestion_id uuid not null references reporting.ingestions (id),
  family       text not null references reporting.sources (family),
  as_of        date not null,
  identifier   text not null check (length(identifier) between 1 and 120),
  row_count    integer not null check (row_count > 0)
);
create index rejected_rows_by_ingestion on reporting.rejected_rows (ingestion_id);

-- 7. Lock everything down ---------------------------------------------------------------------------------------
do $$
declare t text;
begin
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'reporting' and c.relkind = 'r' loop
    execute format('alter table reporting.%I enable row level security', t);
    execute format('alter table reporting.%I force row level security', t);
    -- The only policy: the migrating role (owner of the SECURITY DEFINER functions). Nobody else matches any policy.
    execute format('create policy owner_only on reporting.%I for all to %I using (true) with check (true)', t, current_user);
  end loop;
end $$;

revoke all on all tables in schema reporting from public, anon, authenticated, service_role;
revoke all on all sequences in schema reporting from public, anon, authenticated, service_role;
