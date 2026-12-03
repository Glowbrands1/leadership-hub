-- TEST ONLY. Never apply to a hosted project.
-- The salon HVAC migration creates app.profiles. This suite replays the L10 migrations, not that one,
-- so the limited-scope migration has the same table and the old wide policy to replace.
create table app.profiles (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (length(btrim(display_name)) > 0 and length(display_name) <= 80)
);
alter table app.profiles enable row level security;
revoke all on app.profiles from public, anon, authenticated;
grant select on app.profiles to authenticated;
grant all on app.profiles to service_role;
create policy "salon viewers can read display names" on app.profiles
  for select to authenticated using ((select app.has_role('salon_viewer')));

create function public.hub_display_names()
returns json
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if not (select app.has_role('salon_viewer')) then
    raise exception 'Not authorized to read Salon Details' using errcode = '42501';
  end if;
  return coalesce((select json_object_agg(p.user_id, p.display_name) from app.profiles p), '{}'::json);
end;
$$;
revoke all on function public.hub_display_names() from public, anon;
grant execute on function public.hub_display_names() to authenticated;
