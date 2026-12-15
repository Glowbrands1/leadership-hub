-- Auto-saved recaps (20261125120000). SYNTHETIC data only. Run after local_supabase_stub.sql and every migration
-- (supabase/tests/run_l10_auto_save_tests.sh). Every check raises on failure.
\set ON_ERROR_STOP on
\o /dev/null

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000c1', 'a1@example.test'),
  ('00000000-0000-0000-0000-0000000000c2', 'a2@example.test');
insert into app.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000c1', 'meeting_leadership'),
  ('00000000-0000-0000-0000-0000000000c2', 'meeting_leadership'),
  ('00000000-0000-0000-0000-0000000000c1', 'meeting_stc_dm'),
  ('00000000-0000-0000-0000-0000000000c1', 'meeting_maintenance');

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
-- A meeting that started at 14:00Z (startedAt 1793628000000) and is still marked running.
create function pg_temp.ran(extra jsonb default '{}'::jsonb) returns jsonb language sql as $$
  select jsonb_build_object(
    'cascade', 'Tell the salons about the promo',
    'attendees', '[{"id":"a","name":"Pat Example","rating":9},{"id":"b","name":"Sam Sample","rating":7},{"id":"c","name":"Lee Late","rating":null}]'::jsonb,
    'todos', '[{"id":"t1","text":"Send promo calendar","done":false},{"id":"t2","text":"Done already","done":true}]'::jsonb,
    'issues', '[{"id":"i1","title":"Solved this session","resolved":true,"resolvedSession":"2026-11-02T14:00:00.000Z"},{"id":"i2","title":"Solved last week","resolved":true,"resolvedSession":"prior"},{"id":"i3","title":"Still open","resolved":false}]'::jsonb,
    'timer', jsonb_build_object('started', true, 'running', true, 'ended', false, 'startedAt', 1793628000000, 'accum', 0,
                                'sessionId', '2026-11-02T14:00:00.000Z', 'leader', 'u1', 'leaderLabel', 'Pat', 'leaderView', 'ids')
  ) || extra $$;
-- Saves a document as a1 and then pretends the save happened at `at`.
create function pg_temp.saved(key text, doc jsonb, at timestamptz) returns void language plpgsql as $$
declare v integer;
begin
  select coalesce((select version from l10.meeting_state where meeting_key = key), 0) into v;
  set local role authenticated;
  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
  perform public.l10_save_meeting(key, v, doc);
  reset role;
  update l10.meeting_state set updated_at = at where meeting_key = key;
end $$;

-- The job is not reachable through the Data API.
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select pg_temp.expect_error($$select l10.auto_save_unended_meetings()$$, '42501');
reset role;

-- 1. Never started: no recap, nothing changes.
select pg_temp.saved('maintenance', '{"cascade":"","timer":{"started":false,"running":false,"ended":false,"sessionId":null,"accum":0,"startedAt":null}}', '2026-11-01 10:00Z');
do $$ begin
  if l10.auto_save_unended_meetings('2026-11-02 20:00Z') <> 0 then raise exception 'never-started meeting was closed'; end if;
  if exists (select 1 from l10.meeting_recaps) then raise exception 'never-started meeting got a recap'; end if;
  if (select version from l10.meeting_state where meeting_key = 'maintenance') <> 1 then raise exception 'never-started meeting was saved'; end if;
end $$;

-- 2. Started 14:00, last save 15:20 (80 minutes in), job at 20:00: one auto-saved recap, meeting closed like a save.
select pg_temp.saved('leadership', pg_temp.ran(), '2026-11-02 15:20Z');
do $$
declare rc l10.meeting_recaps; st l10.meeting_state; n integer;
begin
  n := l10.auto_save_unended_meetings('2026-11-02 20:00Z');
  if n <> 1 then raise exception 'expected 1 meeting closed, got %', n; end if;
  select * into rc from l10.meeting_recaps where meeting_key = 'leadership';
  if rc.session_id <> '2026-11-02T14:00:00.000Z' or not rc.auto_saved or rc.created_by is not null then raise exception 'recap identity wrong: %', row_to_json(rc); end if;
  if rc.held_at <> '2026-11-02 14:00Z' then raise exception 'held_at should be the session start, got %', rc.held_at; end if;
  if rc.duration_seconds <> 4800 then raise exception 'duration should stop at the last save (4800), got %', rc.duration_seconds; end if;
  if rc.rating_avg <> 8 or rc.attendee_count <> 3 then raise exception 'ratings wrong: % / %', rc.rating_avg, rc.attendee_count; end if;
  if rc.attendees <> '[{"name":"Pat Example","rating":9},{"name":"Sam Sample","rating":7},{"name":"Lee Late","rating":null}]'::jsonb then raise exception 'attendees wrong: %', rc.attendees; end if;
  if rc.open_todos <> '[{"id":"t1","text":"Send promo calendar","done":false}]'::jsonb then raise exception 'open to-dos wrong: %', rc.open_todos; end if;
  if rc.resolved_issues <> '["Solved this session"]'::jsonb then raise exception 'solved issues wrong: %', rc.resolved_issues; end if;
  if rc.cascade <> 'Tell the salons about the promo' then raise exception 'cascade wrong'; end if;
  select * into st from l10.meeting_state where meeting_key = 'leadership';
  if st.version <> 2 or st.updated_by is not null then raise exception 'meeting not closed as a new version: v% by %', st.version, st.updated_by; end if;
  if st.data->'timer' @> '{"ended":true,"running":false,"autoSaved":true,"accum":4800000,"sessionId":"2026-11-02T14:00:00.000Z"}'::jsonb is not true then raise exception 'timer not closed: %', st.data->'timer'; end if;
  if st.data->'timer'->'startedAt' <> 'null'::jsonb then raise exception 'startedAt should be cleared'; end if;
  if (select count(*) from l10.meeting_state_history where meeting_key = 'leadership' and version = 1) <> 1 then raise exception 'replaced version not kept in history'; end if;
  -- Members are told once (the other member; nobody is "the actor").
  if (select count(*) from app.notifications where kind = 'recap_saved' and item_id = rc.id::text) <> 2 then raise exception 'recap notes: %', (select count(*) from app.notifications where kind = 'recap_saved'); end if;
  -- Running again changes nothing.
  if l10.auto_save_unended_meetings('2026-11-02 21:00Z') <> 0 then raise exception 'second run closed something'; end if;
  if (select count(*) from l10.meeting_recaps) <> 1 then raise exception 'second run added a recap'; end if;
end $$;

-- 3. A person ends the same session afterwards: their recap replaces the auto-saved one (one row, no second note).
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
do $$
declare res jsonb;
begin
  res := public.l10_end_meeting('leadership', '2026-11-02T14:00:00.000Z', 'Typed at the end', 10, 5400, '[{"name":"Pat Example","rating":10}]', '[]', '[]');
  if res->>'created' <> 'true' or res->>'replaced' <> 'true' then raise exception 'replace result wrong: %', res; end if;
  res := public.l10_end_meeting('leadership', '2026-11-02T14:00:00.000Z', 'Again', 9, 5400, '[]', '[]', '[]');
  -- Changed on purpose by 20270104120000: with it a second End replaces the recap too (still one row); before, a no-op.
  if exists (select 1 from pg_proc where proname = '_end_meeting_as' and prosrc like '%the latest End%') then
    if res->>'created' <> 'true' or res->>'replaced' <> 'true' then raise exception 'second End should replace: %', res; end if;
  elsif res->>'created' <> 'false' then raise exception 'second End should not create: %', res; end if;
end $$;
reset role;
do $$
declare rc l10.meeting_recaps;
begin
  if (select count(*) from l10.meeting_recaps where meeting_key = 'leadership') <> 1 then raise exception 'two recaps for one session'; end if;
  select * into rc from l10.meeting_recaps where meeting_key = 'leadership';
  if rc.auto_saved or rc.cascade <> (case when exists (select 1 from pg_proc where proname = '_end_meeting_as' and prosrc like '%the latest End%') then 'Again' else 'Typed at the end' end)
     or rc.rating_avg <> (case when exists (select 1 from pg_proc where proname = '_end_meeting_as' and prosrc like '%the latest End%') then 9 else 10 end) or rc.created_by <> '00000000-0000-0000-0000-0000000000c1' then raise exception 'not replaced: %', row_to_json(rc); end if;
  if rc.held_at <> '2026-11-02 14:00Z' then raise exception 'replace should keep held_at'; end if;
  if (select count(*) from app.notifications where kind = 'recap_saved') <> 2 then raise exception 'replace sent another note'; end if;
end $$;

-- 4. Ended on purpose first (recap saved, but the clock was never marked over): the job closes the clock and
--    leaves the recap exactly as the person saved it.
select pg_temp.saved('stc-dm', pg_temp.ran(), '2026-11-02 15:20Z');
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select public.l10_end_meeting('stc-dm', '2026-11-02T14:00:00.000Z', 'On purpose', 7, 5000, '[]', '[]', '[]');
reset role;
do $$
declare rc l10.meeting_recaps;
begin
  perform l10.auto_save_unended_meetings('2026-11-02 20:00Z');
  if (select count(*) from l10.meeting_recaps where meeting_key = 'stc-dm') <> 1 then raise exception 'job added a recap next to an ended one'; end if;
  select * into rc from l10.meeting_recaps where meeting_key = 'stc-dm';
  if rc.auto_saved or rc.cascade <> 'On purpose' or rc.duration_seconds <> 5000 then raise exception 'job changed a saved recap: %', row_to_json(rc); end if;
  if (select data->'timer'->'ended' from l10.meeting_state where meeting_key = 'stc-dm') <> 'true'::jsonb then raise exception 'clock not closed'; end if;
end $$;

-- 5. Skipped: a clock run for 5 minutes and abandoned; a meeting still being edited; one not yet past its length.
select pg_temp.saved('maintenance', pg_temp.ran(), '2026-11-02 14:05Z');
do $$ begin
  if l10.auto_save_unended_meetings('2026-11-02 20:00Z') <> 0 then raise exception 'a 5-minute clock was auto-saved'; end if;
  if exists (select 1 from l10.meeting_recaps where meeting_key = 'maintenance') then raise exception 'empty recap created'; end if;
end $$;
select pg_temp.saved('maintenance', pg_temp.ran(), '2026-11-02 19:30Z');
do $$ begin
  if l10.auto_save_unended_meetings('2026-11-02 20:00Z') <> 0 then raise exception 'an active meeting was closed'; end if;
end $$;
-- Maintenance is 60 minutes: started 14:00, quiet since 15:20; at 16:30 it is not yet 2 hours past its length.
select pg_temp.saved('maintenance', pg_temp.ran(), '2026-11-02 15:20Z');
do $$ begin
  if l10.auto_save_unended_meetings('2026-11-02 16:30Z') <> 0 then raise exception 'closed before length + grace'; end if;
  if l10.auto_save_unended_meetings('2026-11-02 17:30Z') <> 1 then raise exception 'not closed after length + grace'; end if;
end $$;

\o
select 'l10_auto_save_test: all checks passed';
