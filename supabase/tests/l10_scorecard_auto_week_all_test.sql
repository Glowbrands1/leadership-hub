-- Every meeting's scorecard gets its week every Sunday (20270101120000). SYNTHETIC data only. Run after
-- local_supabase_stub.sql and every migration (supabase/tests/run_l10_partner_tests.sh). Every check raises on failure.
-- Pau, 14 Dec 2026: "can you check if metrics in bubbles, sunny and leadership hub auto add a column every sunday? i
-- think we have it in bubble but lets do sunny and leadership hub too and all meetings".
\set ON_ERROR_STOP on
\o /dev/null

-- The list of switched-on meetings is gone: every meeting is covered, including one added later.
do $$ begin
  if to_regclass('l10.scorecard_auto_weeks') is not null then raise exception 'l10.scorecard_auto_weeks still exists'; end if;
end $$;
insert into l10.meetings (key, name, team, cadence) values ('test-new', 'Test L10', 'Test team', 'Fridays · 60 min');

-- The scorecards as they were on Sunday 13 Dec 2026: bcs-dm already had 13 Dec, the others ended 6 Dec or earlier.
delete from l10.meeting_state where meeting_key in ('bcs-dm', 'bcs-gm', 'stc-dm', 'leadership', 'stc-sd-two', 'maintenance', 'test-new');
insert into l10.meeting_state (meeting_key, data, version) values
  ('bcs-dm',      '{"weekEndings":["12/06/2026","12/13/2026"],"weekCount":2,"scorecard":[{"id":"a","weeks":[1,2]}]}', 3),
  ('bcs-gm',      '{"weekEndings":["11/29/2026","12/06/2026"],"weekCount":2,"scorecard":[{"id":"b","weeks":[1,2]}]}', 3),
  ('stc-dm',      '{"weekEndings":["11/29/2026","12/06/2026"],"weekCount":2,"scorecard":[{"id":"c","weeks":[1,null]}]}', 3),
  ('leadership',  '{"weekEndings":["12/06/2026"],"weekCount":1,"scorecard":[{"id":"d","weeks":[7]}]}', 3),
  ('stc-sd-two',  '{"weekEndings":["11/29/2026"],"weekCount":1,"scorecard":[{"id":"e","weeks":[5]}]}', 3),
  ('maintenance', '{"weekEndings":["08/09/2026"],"weekCount":1,"scorecard":[{"id":"f","weeks":[9]}]}', 3),
  ('test-new',    '{"weekEndings":["12/06/2026"],"weekCount":1,"scorecard":[]}', 3);

-- Monday 14 Dec: every meeting behind gets its columns; bcs-dm, already up to date, is not saved again.
do $$
declare d jsonb;
begin
  if l10.auto_add_scorecard_weeks('2026-12-14 15:00Z') <> 6 then raise exception 'expected six meetings to change'; end if;
  if (select version from l10.meeting_state where meeting_key = 'bcs-dm') <> 3 then raise exception 'bcs-dm saved again'; end if;
  select data into d from l10.meeting_state where meeting_key = 'bcs-gm';
  if d->'weekEndings' <> '["11/29/2026","12/06/2026","12/13/2026"]'::jsonb or d->'weekCount' <> '3'::jsonb
    or d->'scorecard'->0->'weeks' <> '[1,2,null]'::jsonb then raise exception 'bcs-gm (Ask Bubbles): %', d; end if;
  select data into d from l10.meeting_state where meeting_key = 'stc-dm';
  if d->'weekEndings'->-1 <> '"12/13/2026"'::jsonb or d->'scorecard'->0->'weeks' <> '[1,null,null]'::jsonb then raise exception 'stc-dm (Ask Sunny): %', d; end if;
  select data into d from l10.meeting_state where meeting_key = 'leadership';
  if d->'weekEndings' <> '["12/06/2026","12/13/2026"]'::jsonb then raise exception 'leadership: %', d; end if;
  select data into d from l10.meeting_state where meeting_key = 'stc-sd-two';
  if d->'weekEndings' <> '["11/29/2026","12/06/2026","12/13/2026"]'::jsonb or d->'scorecard'->0->'weeks' <> '[5,null,null]'::jsonb
    then raise exception 'stc-sd-two: %', d; end if;
  -- Idle since August: 18 weeks caught up in one run (up to 26).
  select data into d from l10.meeting_state where meeting_key = 'maintenance';
  if jsonb_array_length(d->'weekEndings') <> 19 or d->'weekEndings'->-1 <> '"12/13/2026"'::jsonb
    or jsonb_array_length(d->'scorecard'->0->'weeks') <> 19 then raise exception 'maintenance: %', d->'weekEndings'; end if;
  if (select data->'weekEndings'->-1 from l10.meeting_state where meeting_key = 'test-new') <> '"12/13/2026"'::jsonb
    then raise exception 'a meeting added later was left out'; end if;
end $$;

-- A scorecard with no weekEndings key at all is left alone.
update l10.meeting_state set data = '{"scorecard":[]}' where meeting_key = 'test-new';

-- Sunday 20 Dec, the scheduled run: every one of the others gets "14 Dec – 20 Dec".
do $$ begin
  if l10.auto_add_scorecard_weeks('2026-12-20 06:07Z') <> 6 then raise exception 'expected six meetings to change on 20 Dec'; end if;
  if exists (select 1 from l10.meeting_state where meeting_key in ('bcs-dm', 'bcs-gm', 'stc-dm', 'leadership', 'stc-sd-two', 'maintenance')
              and data->'weekEndings'->-1 <> '"12/20/2026"'::jsonb) then raise exception 'a meeting missed 20 Dec'; end if;
  if (select data from l10.meeting_state where meeting_key = 'test-new') <> '{"scorecard":[]}'::jsonb then raise exception 'test-new changed'; end if;
end $$;

\o
select 'ok l10_scorecard_auto_week_all_test';
