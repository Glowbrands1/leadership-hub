-- Recap delete / restore (20261126120000). SYNTHETIC data only. Run after local_supabase_stub.sql and every migration
-- (supabase/tests/run_l10_recap_delete_tests.sh). Every check raises on failure.
\set ON_ERROR_STOP on
\o /dev/null

-- d1 hub admin (not a meeting member), d2 leadership member (not admin), d3 no role.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000d1', 'admin@example.test'),
  ('00000000-0000-0000-0000-0000000000d2', 'member@example.test'),
  ('00000000-0000-0000-0000-0000000000d3', 'nobody@example.test');
insert into app.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000d1', 'hub_admin'),
  ('00000000-0000-0000-0000-0000000000d2', 'meeting_leadership');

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

-- Two recaps for Leadership, ended by the member.
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d2');
select public.l10_end_meeting('leadership', 'S-keep', 'Keep me', 8, 3600, '[{"name":"M","rating":8}]', '[]', '[]');
select public.l10_end_meeting('leadership', 'S-test', 'Test recap', null, 8, '[]', '[]', '[]');
reset role;
create temp table ids as select session_id, id from l10.meeting_recaps;
grant select on ids to authenticated;

-- 1. A member of the meeting who is not an admin is refused, as is someone with no role; nothing changes.
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d2');
select pg_temp.expect_error(format('select public.l10_delete_recap(%L)', (select id from ids where session_id = 'S-test')), '42501');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d3');
select pg_temp.expect_error(format('select public.l10_delete_recap(%L)', (select id from ids where session_id = 'S-test')), '42501');
select pg_temp.expect_error(format('select public.l10_restore_recap(%L)', (select id from ids where session_id = 'S-test')), '42501');
reset role;
do $$ begin
  if exists (select 1 from l10.meeting_recaps where deleted_at is not null) then raise exception 'a refused call deleted something'; end if;
  if exists (select 1 from l10.meeting_recap_audit) then raise exception 'a refused call wrote audit'; end if;
end $$;
-- anon cannot even call it.
set role anon;
select pg_temp.expect_error($$select public.l10_delete_recap('00000000-0000-0000-0000-000000000000')$$, '42501');
reset role;

-- 2. The admin deletes the test recap: soft delete, one audit row; a second call changes nothing.
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
do $$
declare res jsonb; target uuid := (select id from ids where session_id = 'S-test');
begin
  res := public.l10_delete_recap(target);
  if res->>'deleted' <> 'true' or res ? 'already' then raise exception 'delete result: %', res; end if;
  res := public.l10_delete_recap(target);
  if res->>'already' <> 'true' then raise exception 'second delete should be a no-op: %', res; end if;
  perform pg_temp.expect_error($q$select public.l10_delete_recap('00000000-0000-0000-0000-000000000000')$q$, '22023');
end $$;
reset role;
do $$
declare rc l10.meeting_recaps;
begin
  select * into rc from l10.meeting_recaps where session_id = 'S-test';
  if rc.deleted_at is null or rc.deleted_by <> '00000000-0000-0000-0000-0000000000d1' then raise exception 'not soft-deleted: %', row_to_json(rc); end if;
  if (select count(*) from l10.meeting_recaps) <> 2 then raise exception 'the row was removed (should be a soft delete)'; end if;
  if (select string_agg(action || ':' || actor, ',') from l10.meeting_recap_audit) <> 'deleted:00000000-0000-0000-0000-0000000000d1' then
    raise exception 'audit: %', (select string_agg(action, ',') from l10.meeting_recap_audit);
  end if;
end $$;

-- 3. Hidden from the member everywhere: the list and a direct read. The other recap is still there.
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d2');
do $$ begin
  if (select string_agg(session_id, ',') from public.l10_list_recaps('leadership')) <> 'S-keep' then raise exception 'list: %', (select string_agg(session_id, ',') from public.l10_list_recaps('leadership')); end if;
  if (select string_agg(session_id, ',') from public.l10_list_recaps(null)) <> 'S-keep' then raise exception 'list all'; end if;
  if exists (select 1 from l10.meeting_recaps where session_id = 'S-test') then raise exception 'direct read shows a deleted recap'; end if;
  if exists (select 1 from l10.meeting_recap_audit) then raise exception 'a non-admin can read the audit'; end if;
end $$;
-- 4. Ending that session again does not bring it back or add a second recap.
do $$
declare res jsonb;
begin
  res := public.l10_end_meeting('leadership', 'S-test', 'Again', 9, 60, '[]', '[]', '[]');
  if res->>'created' <> 'false' then raise exception 'End resurrected a deleted session: %', res; end if;
end $$;
reset role;
do $$ begin
  if (select count(*) from l10.meeting_recaps where session_id = 'S-test') <> 1 then raise exception 'duplicate recap'; end if;
  if (select deleted_at from l10.meeting_recaps where session_id = 'S-test') is null then raise exception 'End restored it'; end if;
  if (select cascade from l10.meeting_recaps where session_id = 'S-test') <> 'Test recap' then raise exception 'End changed a deleted recap'; end if;
end $$;

-- 4b. The scheduled auto-save does not bring it back either (same session left running and quiet).
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d2');
select public.l10_save_meeting('leadership', 0, '{"cascade":"","attendees":[],"todos":[],"issues":[],"timer":{"started":true,"running":true,"ended":false,"startedAt":1793628000000,"accum":0,"sessionId":"S-test"}}');
reset role;
update l10.meeting_state set updated_at = '2026-11-02 15:20Z' where meeting_key = 'leadership';
do $$ begin
  -- sessionId "S-test" is not a timestamp, so the job takes the last save as the start: 15:20 + 90 min + 2 h = 18:50, before 23:00.
  perform l10.auto_save_unended_meetings('2026-11-02 23:00Z');
  if (select count(*) from l10.meeting_recaps where session_id = 'S-test') <> 1 then raise exception 'auto-save added a recap'; end if;
  if (select deleted_at from l10.meeting_recaps where session_id = 'S-test') is null then raise exception 'auto-save restored a deleted recap'; end if;
end $$;

-- 5. The admin can read the audit and restore it; restore is idempotent too.
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
do $$
declare res jsonb; target uuid := (select id from ids where session_id = 'S-test');
begin
  if (select count(*) from l10.meeting_recap_audit) <> 1 then raise exception 'the admin cannot read the audit'; end if;
  res := public.l10_restore_recap(target);
  if res->>'restored' <> 'true' or res ? 'already' then raise exception 'restore: %', res; end if;
  res := public.l10_restore_recap(target);
  if res->>'already' <> 'true' then raise exception 'second restore: %', res; end if;
end $$;
reset role;
do $$ begin
  if (select deleted_at from l10.meeting_recaps where session_id = 'S-test') is not null then raise exception 'not restored'; end if;
  if (select string_agg(action, ',' order by id) from l10.meeting_recap_audit) <> 'deleted,restored' then raise exception 'audit after restore'; end if;
  -- The audit is append-only.
  perform pg_temp.expect_error($q$delete from l10.meeting_recap_audit$q$, '55000');
end $$;
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d2');
do $$ begin
  if (select count(*) from public.l10_list_recaps('leadership')) <> 2 then raise exception 'restored recap not listed again'; end if;
end $$;
reset role;

\o
select 'l10_recap_delete_test: all checks passed';
