-- No auto-end, and End -> Resume -> End (20270104120000). SYNTHETIC data only. Run after local_supabase_stub.sql and every
-- L10 migration (supabase/tests/run_l10_partner_tests.sh). Every check raises on failure.
-- Pau, 15 Dec 2026: "no it shouldn auto end"; "should be can pause resume, or close or end and save".
\set ON_ERROR_STOP on
\o /dev/null

-- q1: STC DM member. Invented people only.
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000f1', 'noend1@example.test', now() - interval '30 days');
insert into app.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000000f1', 'meeting_stc_dm');

create function pg_temp.as_user(uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, false);
end $$;

-- 1. Auto-saved recaps longer than the planned length (a clock left running overnight) are cut to it when the migration
--    runs; a shorter auto-saved one and a person's long recap are left as they were. Re-running the migration is safe.
insert into l10.meeting_recaps (meeting_key, session_id, cascade, rating_avg, attendee_count, duration_seconds, attendees, open_todos, resolved_issues, auto_saved)
values ('stc-dm', 'S-night', '', null, 0, 86400, '[]', '[]', '[]', true),
       ('stc-dm', 'S-short', '', null, 0, 2700, '[]', '[]', '[]', true),
       ('stc-dm', 'S-long-person', '', 8, 0, 10800, '[]', '[]', '[]', false);
\ir ../migrations/20270104120000_l10_no_auto_end.sql
do $$
declare planned integer := coalesce(substring((select cadence from l10.meetings where key = 'stc-dm') from '(\d+)\s*min')::integer, 90) * 60;
begin
  if (select duration_seconds from l10.meeting_recaps where session_id = 'S-night') <> planned then raise exception 'the 24 h auto-saved recap was not cut to % s', planned; end if;
  if (select duration_seconds from l10.meeting_recaps where session_id = 'S-short') <> 2700 then raise exception 'a shorter auto-saved recap changed'; end if;
  if (select duration_seconds from l10.meeting_recaps where session_id = 'S-long-person') <> 10800 then raise exception 'a recap someone saved changed'; end if;
end $$;

-- 2. End -> Resume -> End: the second End replaces the first recap (one row, held_at kept, no second notification).
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
do $$
declare a jsonb; b jsonb; notes_before integer;
begin
  a := public.l10_end_meeting('stc-dm', 'S-resumed', 'First end', 7, 1800, '[{"name":"Ada Example","rating":7}]', '[]', '[]', 'Before resuming');
  if (a->>'created')::boolean is not true then raise exception 'first End: %', a; end if;
  notes_before := (select count(*) from app.notifications where kind = 'recap_saved');
  b := public.l10_end_meeting('stc-dm', 'S-resumed', 'Second end', 9, 4200, '[{"name":"Ada Example","rating":9}]', '[]', '["Fixed the schedule"]', 'After resuming');
  if (b->>'created')::boolean is not true or (b->>'replaced')::boolean is not true or b->>'id' <> a->>'id' then raise exception 'second End: % %', a, b; end if;
  if (select count(*) from app.notifications where kind = 'recap_saved') <> notes_before then raise exception 'the second End sent another recap note'; end if;
end $$;
reset role;
do $$
declare rc l10.meeting_recaps;
begin
  if (select count(*) from l10.meeting_recaps where session_id = 'S-resumed') <> 1 then raise exception 'two recaps for one session'; end if;
  select * into rc from l10.meeting_recaps where session_id = 'S-resumed';
  if rc.cascade <> 'Second end' or rc.rating_avg <> 9 or rc.duration_seconds <> 4200 or rc.notes <> 'After resuming' or rc.resolved_issues <> '["Fixed the schedule"]'::jsonb or rc.auto_saved then
    raise exception 'not the second End: %', row_to_json(rc);
  end if;
end $$;

-- 3. The partner path (Ask Sunny / Ask Bubbles) follows the same rule.
set role service_role;
select public.l10_partner_end_meeting('ask-sunny', 'noend1@example.test', 'stc-dm', 'S-partner-resumed', 'One', 8, 600, '[]', '[]', '[]', 'first');
select public.l10_partner_end_meeting('ask-sunny', 'noend1@example.test', 'stc-dm', 'S-partner-resumed', 'Two', 9, 900, '[]', '[]', '[]', 'second');
reset role;
do $$ begin
  if (select count(*) from l10.meeting_recaps where session_id = 'S-partner-resumed') <> 1 then raise exception 'partner: two recaps'; end if;
  if (select notes from l10.meeting_recaps where session_id = 'S-partner-resumed') <> 'second' then raise exception 'partner: the second End was not kept'; end if;
end $$;

-- 4. A deleted recap stays deleted: ending its session again neither restores nor rewrites it.
update l10.meeting_recaps set deleted_at = now() where session_id = 'S-resumed';
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
do $$
declare res jsonb;
begin
  res := public.l10_end_meeting('stc-dm', 'S-resumed', 'Third end', 5, 60, '[]', '[]', '[]');
  if (res->>'created')::boolean is not false then raise exception 'End rewrote a deleted recap: %', res; end if;
end $$;
reset role;
do $$ begin
  if (select deleted_at from l10.meeting_recaps where session_id = 'S-resumed') is null then raise exception 'the deleted recap came back'; end if;
  if (select cascade from l10.meeting_recaps where session_id = 'S-resumed') <> 'Second end' then raise exception 'the deleted recap was rewritten'; end if;
end $$;
