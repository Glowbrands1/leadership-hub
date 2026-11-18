-- Partner admin actions (20261202120000_l10_partner_admin). SYNTHETIC data only. Run after local_supabase_stub.sql and
-- every L10 migration (supabase/tests/run_l10_partner_tests.sh). Every check raises on failure.
\set ON_ERROR_STOP on
\o /dev/null

-- adm is a hub admin; mem is an STC DM member; lo is Leadership only.
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000f1', 'adm@example.test', now()),
  ('00000000-0000-0000-0000-0000000000f2', 'mem@example.test', now()),
  ('00000000-0000-0000-0000-0000000000f3', 'lo@example.test', now());
insert into app.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000f1', 'hub_admin'),
  ('00000000-0000-0000-0000-0000000000f2', 'meeting_stc_dm'),
  ('00000000-0000-0000-0000-0000000000f3', 'meeting_leadership');
insert into l10.meeting_recaps (id, meeting_key, session_id, attendee_count) values
  ('00000000-0000-0000-0000-00000000aa01', 'stc-dm', 'stc-1', 3),
  ('00000000-0000-0000-0000-00000000aa02', 'leadership', 'lead-1', 3);

create function pg_temp.expect_error(stmt text, code text) returns void language plpgsql as $$
begin
  execute stmt;
  raise exception 'expected error % but the statement succeeded: %', code, stmt;
exception when others then
  if sqlstate <> code then raise exception 'expected % but got % (%): %', code, sqlstate, sqlerrm, stmt; end if;
end $$;
grant execute on function pg_temp.expect_error(text, text) to authenticated, service_role;

-- 1. whoami says who is a hub admin (display only); a member is not.
set role service_role;
do $$ begin
  if (public.l10_partner_whoami('ask-sunny', 'adm@example.test') ->> 'is_hub_admin')::boolean is not true then raise exception 'admin not flagged'; end if;
  if (public.l10_partner_whoami('ask-sunny', 'mem@example.test') ->> 'is_hub_admin')::boolean is not false then raise exception 'member flagged as admin'; end if;
  if (public.l10_partner_whoami('ask-sunny', 'nobody@example.test') ->> 'is_hub_admin')::boolean is not false then raise exception 'unknown flagged'; end if;
  -- Still only the allowlist, admin or not.
  -- (stc-dm, plus the three SD L10s since 17 Nov 2026.)
  if jsonb_array_length(public.l10_partner_whoami('ask-sunny', 'adm@example.test') -> 'meetings') <> (select count(*) from l10.partner_meetings where partner_id = 'ask-sunny') then raise exception 'admin sees more than the allowlist'; end if;
end $$;

-- 2. Delete / restore a recap: hub admins only, only for an allowlisted meeting, only as the right partner.
select pg_temp.expect_error($q$select public.l10_partner_delete_recap('ask-sunny', 'mem@example.test', '00000000-0000-0000-0000-00000000aa01')$q$, '42501');
select pg_temp.expect_error($q$select public.l10_partner_delete_recap('ask-sunny', 'adm@example.test', '00000000-0000-0000-0000-00000000aa02')$q$, '42501');
select pg_temp.expect_error($q$select public.l10_partner_delete_recap('ask-bubbles', 'adm@example.test', '00000000-0000-0000-0000-00000000aa01')$q$, '42501');
select pg_temp.expect_error($q$select public.l10_partner_delete_recap('ask-sunny', 'adm@example.test', '00000000-0000-0000-0000-0000000000ff')$q$, '22023');
do $$ begin
  if public.l10_partner_delete_recap('ask-sunny', 'ADM@example.test', '00000000-0000-0000-0000-00000000aa01') ->> 'deleted' <> 'true' then raise exception 'admin delete failed'; end if;
  if public.l10_partner_delete_recap('ask-sunny', 'adm@example.test', '00000000-0000-0000-0000-00000000aa01') ->> 'already' <> 'true' then raise exception 'second delete not "already"'; end if;
end $$;
reset role;
do $$ begin
  if (select deleted_by::text from l10.meeting_recaps where id = '00000000-0000-0000-0000-00000000aa01') <> '00000000-0000-0000-0000-0000000000f1' then raise exception 'delete not attributed to the admin'; end if;
  if (select string_agg(action || ':' || actor, ',') from l10.meeting_recap_audit) <> 'deleted:00000000-0000-0000-0000-0000000000f1' then raise exception 'audit row wrong'; end if;
end $$;
set role service_role;
select pg_temp.expect_error($q$select public.l10_partner_restore_recap('ask-sunny', 'mem@example.test', '00000000-0000-0000-0000-00000000aa01')$q$, '42501');
do $$ begin
  if public.l10_partner_restore_recap('ask-sunny', 'adm@example.test', '00000000-0000-0000-0000-00000000aa01') ->> 'restored' <> 'true' then raise exception 'admin restore failed'; end if;
end $$;
reset role;
do $$ begin
  if (select deleted_at from l10.meeting_recaps where id = '00000000-0000-0000-0000-00000000aa01') is not null then raise exception 'not restored'; end if;
end $$;

-- 3. Nobody but service_role reaches the partner functions or the internal bodies.
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000f1","role":"authenticated"}', false);
select pg_temp.expect_error($q$select public.l10_partner_delete_recap('ask-sunny', 'adm@example.test', '00000000-0000-0000-0000-00000000aa01')$q$, '42501');
select pg_temp.expect_error($q$select l10._delete_recap_as('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-00000000aa01')$q$, '42501');
-- The Hub's own function still works for a signed-in admin.
do $$ begin
  if public.l10_delete_recap('00000000-0000-0000-0000-00000000aa02') ->> 'deleted' <> 'true' then raise exception 'hub delete broke'; end if;
end $$;
reset role;

\o
select 'l10 partner admin tests passed';
