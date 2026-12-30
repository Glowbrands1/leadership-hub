-- The company chosen for a person on the Company Brain page (/admin/brain). Applied 30 Dec 2026 (Pau).
--
-- The Hub works a person's company out from the org chart or their L10s, which leaves company-wide people "Not set".
-- app.brain_companies holds what an admin picked instead: Sun Tan City, Buff City Soap or both.
-- Same people as app.brain_links (app.can_manage_brain(), 20270112120000), by row level security.
--
-- Changes nothing else: no existing table, function, role or row.
-- Rollback: drop the two public functions and app.brain_companies.

create table app.brain_companies (
  user_id uuid        primary key references auth.users (id) on delete cascade,
  company text        not null check (company in ('stc', 'bcs', 'both')),
  set_by  uuid        default auth.uid() references auth.users (id) on delete set null,
  set_at  timestamptz not null default now()
);

alter table app.brain_companies enable row level security;
revoke all on app.brain_companies from public, anon, authenticated;
grant select, insert, update on app.brain_companies to authenticated;
grant all on app.brain_companies to service_role;

create policy "admins and leadership read brain companies" on app.brain_companies
  for select to authenticated using ((select app.can_manage_brain()));
create policy "admins and leadership add brain companies" on app.brain_companies
  for insert to authenticated with check ((select app.can_manage_brain()) and set_by = (select auth.uid()));
create policy "admins and leadership change brain companies" on app.brain_companies
  for update to authenticated using ((select app.can_manage_brain())) with check ((select app.can_manage_brain()) and set_by = (select auth.uid()));

-- Both run as the caller, so the policies above decide.
create function public.hub_brain_companies()
returns jsonb language sql stable security invoker set search_path = ''
as $$ select coalesce(jsonb_object_agg(user_id, company), '{}'::jsonb) from app.brain_companies $$;

create function public.hub_brain_company_set(p_user uuid, p_company text)
returns void language sql security invoker set search_path = ''
as $$
  insert into app.brain_companies (user_id, company) values (p_user, p_company)
  on conflict (user_id) do update set company = excluded.company, set_by = (select auth.uid()), set_at = now()
$$;

revoke all on function public.hub_brain_companies(), public.hub_brain_company_set(uuid, text) from public, anon;
grant execute on function public.hub_brain_companies(), public.hub_brain_company_set(uuid, text) to authenticated;
