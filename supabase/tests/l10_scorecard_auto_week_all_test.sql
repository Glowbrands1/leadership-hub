-- Every meeting's scorecard gets its week every Sunday (20270101120000). SYNTHETIC data only. Run after
-- local_supabase_stub.sql and every migration (supabase/tests/run_l10_partner_tests.sh). Every check raises on failure.
-- Pau, 14 Dec 2026: "can you check if metrics in bubbles, sunny and leadership hub auto add a column every sunday? i
-- think we have it in bubble but lets do sunny and leadership hub too and all meetings".
\set ON_ERROR_STOP on
\o /dev/null

-- Changed on purpose when merged with the applied migration (14 Dec 2026): the job no longer reads a per-meeting list
-- (l10.scorecard_auto_weeks is dropped), so instead of "every meeting is on the list" and "a new meeting is put on it by
-- a trigger", this checks the list is gone and a meeting added later is included with nothing switched on.
do $$ begin
  if to_regclass('l10.scorecard_auto_weeks') is not null then raise exception 'the per-meeting list should be dropped'; end if;
end $$;
insert into l10.meetings (key, name, team, cadence) values ('test-new', 'Test L10', 'Test team', 'Fridays · 60 min');
insert into l10.meeting_state (meeting_key, data, version) values ('test-new', '{"weekEndings":["12/13/2026"],"weekCount":1,"scorecard":[]}', 1);
do $$ begin
  -- Run first, then read: one statement reads the row as it was before its own update.
  if l10.auto_add_scorecard_weeks('2026-12-20 06:07Z') < 1 then raise exception 'nothing changed'; end if;
  if (select data->'weekEndings' from l10.meeting_state where meeting_key = 'test-new') <> '["12/13/2026","12/20/2026"]'::jsonb
    then raise exception 'a meeting added later did not get its week: %', (select data from l10.meeting_state where meeting_key = 'test-new'); end if;
end $$;
delete from l10.meeting_state where meeting_key = 'test-new';

-- The scorecards as they were on Sunday 13 Dec 2026 before the change: bcs-dm already had 13 Dec, the others ended 6 Dec.
delete from l10.meeting_state where meeting_key in ('bcs-dm', 'bcs-gm', 'stc-dm', 'leadership', 'stc-sd-two');
insert into l10.meeting_state (meeting_key, data, version) values
  ('bcs-dm',     '{"weekEndings":["12/06/2026","12/13/2026"],"weekCount":2,"scorecard":[{"id":"a","weeks":[1,2]}]}', 3),
  ('bcs-gm',     '{"weekEndings":["11/29/2026","12/06/2026"],"weekCount":2,"scorecard":[{"id":"b","weeks":[1,2]}]}', 3),
  ('stc-dm',     '{"weekEndings":["11/29/2026","12/06/2026"],"weekCount":2,"scorecard":[{"id":"c","weeks":[1,null]}]}', 3),
  ('leadership', '{"weekEndings":["12/06/2026"],"weekCount":1,"scorecard":[{"id":"d","weeks":[7]}]}', 3),
  ('stc-sd-two', '{"weekEndings":["11/29/2026"],"weekCount":1,"scorecard":[{"id":"e","weeks":[5]}]}', 3);

-- Monday 14 Dec: every meeting behind gets its column; bcs-dm, already up to date, is not saved again.
do $$
declare d jsonb;
begin
  if l10.auto_add_scorecard_weeks('2026-12-14 15:00Z') <> 4 then raise exception 'expected four meetings to change'; end if;
  if (select version from l10.meeting_state where meeting_key = 'bcs-dm') <> 3 then raise exception 'bcs-dm saved again'; end if;
  select data into d from l10.meeting_state where meeting_key = 'bcs-gm';
  if d->'weekEndings' <> '["11/29/2026","12/06/2026","12/13/2026"]'::jsonb or d->'weekCount' <> '3'::jsonb
    or d->'scorecard'->0->'weeks' <> '[1,2,null]'::jsonb then raise exception 'bcs-gm: %', d; end if;
  select data into d from l10.meeting_state where meeting_key = 'stc-dm';
  if d->'weekEndings'->-1 <> '"12/13/2026"'::jsonb or d->'scorecard'->0->'weeks' <> '[1,null,null]'::jsonb then raise exception 'stc-dm: %', d; end if;
  select data into d from l10.meeting_state where meeting_key = 'leadership';
  if d->'weekEndings' <> '["12/06/2026","12/13/2026"]'::jsonb then raise exception 'leadership: %', d; end if;
  -- A missed Sunday is caught up.
  select data into d from l10.meeting_state where meeting_key = 'stc-sd-two';
  if d->'weekEndings' <> '["11/29/2026","12/06/2026","12/13/2026"]'::jsonb or d->'scorecard'->0->'weeks' <> '[5,null,null]'::jsonb
    then raise exception 'stc-sd-two: %', d; end if;
end $$;

-- Sunday 20 Dec, the scheduled run: every one of them gets "14 Dec – 20 Dec".
do $$ begin
  if l10.auto_add_scorecard_weeks('2026-12-20 06:07Z') <> 5 then raise exception 'expected five meetings to change on 20 Dec'; end if;
  if exists (select 1 from l10.meeting_state where meeting_key in ('bcs-dm', 'bcs-gm', 'stc-dm', 'leadership', 'stc-sd-two')
              and data->'weekEndings'->-1 <> '"12/20/2026"'::jsonb) then raise exception 'a meeting missed 20 Dec'; end if;
end $$;

\o
select 'ok l10_scorecard_auto_week_all_test';
