-- What the live database already has from the Woven status sync (applied there as woven_disabled_hub_removal; the file is
-- not in this repo), cut down to what 20270117120000 needs. Tests only.
create table l10.woven_account_status (
  source text not null, email text not null, display_name text, app_status text, woven_linked boolean, woven_status text,
  refreshed_at timestamptz not null default now(), primary key (source, email));
create table l10.woven_status_refresh (source text primary key, refreshed_at timestamptz, row_count int);
create function l10.apply_woven_disabled_removals(p_dry_run boolean default true) returns jsonb language sql as $$ select '{}'::jsonb $$;
create function l10.woven_users_for_email(p_email text) returns table (user_id uuid) language sql stable security definer set search_path = '' as $$
  select u.id from auth.users u where lower(u.email) = lower(btrim(p_email))
  union
  select a.user_id from app.user_email_aliases a where lower(a.email) = lower(btrim(p_email))
$$;
create function public.hub_woven_status_receive(p_source text, p_rows jsonb) returns jsonb language sql as $$ select '{}'::jsonb $$;
revoke all on function public.hub_woven_status_receive(text, jsonb) from public;
grant execute on function public.hub_woven_status_receive(text, jsonb) to service_role;
