-- Tests for 20261118120000_l10_org_chart_access.sql. SYNTHETIC users only.
-- Run with supabase/tests/run_l10_org_chart_tests.sh (scratch Postgres, nothing is applied anywhere).
\set ON_ERROR_STOP on

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000b1', 'leadership@example.com'),
  ('00000000-0000-0000-0000-0000000000b2', 'maintenance@example.com'),
  ('00000000-0000-0000-0000-0000000000b3', 'nobody@example.com'),
  ('00000000-0000-0000-0000-0000000000b4', 'admin@example.com'),
  ('00000000-0000-0000-0000-0000000000b5', 'expired@example.com');
insert into app.user_roles (user_id, role, expires_at) values
  ('00000000-0000-0000-0000-0000000000b1', 'meeting_leadership', null),
  ('00000000-0000-0000-0000-0000000000b2', 'meeting_maintenance', null),
  ('00000000-0000-0000-0000-0000000000b4', 'hub_admin', null),
  ('00000000-0000-0000-0000-0000000000b5', 'meeting_leadership', now() - interval '1 day');

create function pg_temp.as_user(uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, false);
end $$;

create function pg_temp.expect_error(stmt text, code text) returns void language plpgsql as $$
begin
  execute stmt;
  raise exception 'expected error % but the statement succeeded: %', code, stmt;
exception when others then
  if sqlstate <> code then raise exception 'expected % but got % (%): %', code, sqlstate, sqlerrm, stmt; end if;
end $$;

create function pg_temp.can(uid text) returns boolean language plpgsql as $$
begin
  perform pg_temp.as_user(uid);
  return public.l10_can_view_org_chart();
end $$;

set role authenticated;

do $$ begin
  if not pg_temp.can('00000000-0000-0000-0000-0000000000b1') then raise exception 'leadership member must see the org chart'; end if;
  if not pg_temp.can('00000000-0000-0000-0000-0000000000b4') then raise exception 'hub_admin must see the org chart'; end if;
  if pg_temp.can('00000000-0000-0000-0000-0000000000b2') then raise exception 'a maintenance-only member must not see the org chart'; end if;
  if pg_temp.can('00000000-0000-0000-0000-0000000000b3') then raise exception 'a person with no role must not see the org chart'; end if;
  if pg_temp.can('00000000-0000-0000-0000-0000000000b5') then raise exception 'an expired grant must not see the org chart'; end if;
end $$;

-- Signed out (no session): false, not an error, and never true.
select set_config('request.jwt.claims', '', false);
do $$ begin
  if public.l10_can_view_org_chart() is distinct from false then raise exception 'no session must not see the org chart'; end if;
end $$;

-- The anonymous role cannot call it at all.
reset role;
set role anon;
select pg_temp.expect_error($$select public.l10_can_view_org_chart()$$, '42501');

reset role;
select 'org chart access tests passed' as result;
