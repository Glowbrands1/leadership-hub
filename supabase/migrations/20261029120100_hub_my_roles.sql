-- The signed-in person's active roles, for the request proxy (no role -> "no access"
-- page). Security invoker: the existing policy on app.user_roles already limits the
-- rows to the caller's own, and expired grants are filtered here.
create function public.hub_my_roles()
returns text[]
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(array_agg(ur.role order by ur.role), '{}')
  from app.user_roles ur
  where ur.user_id = (select auth.uid())
    and (ur.expires_at is null or ur.expires_at > now());
$$;

revoke all on function public.hub_my_roles() from public, anon;
grant execute on function public.hub_my_roles() to authenticated;
