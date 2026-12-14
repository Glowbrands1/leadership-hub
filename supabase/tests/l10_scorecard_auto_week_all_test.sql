-- Every meeting's scorecard gets its week every Sunday (20270101120000). SYNTHETIC data only. Run after
-- local_supabase_stub.sql and every migration (supabase/tests/run_l10_partner_tests.sh). Every check raises on failure.
-- Pau, 14 Dec 2026: "can you check if metrics in bubbles, sunny and leadership hub auto add a column every sunday? i
-- think we have it in bubble but lets do sunny and leadership hub too and all meetings".
\set ON_ERROR_STOP on
\o /dev/null

-- Every meeting is on the list: the Hub's, Ask Bubbles' and Ask Sunny's.
do $$ begin
  if exists (select 1 from l10.meetings m where not exists (select 1 from l10.scorecard_auto_weeks a where a.meeting_key = m.key))
    then raise exception 'not every meeting is switched on: %',
      (select string_agg(key, ', ') from l10.meetings m where not exists (select 1 from l10.scorecard_auto_weeks a where a.meeting_key = m.key));
  end if;
  if not exists (select 1 from l10.scorecard_auto_weeks where meeting_key = 'stc-dm') then raise exception 'stc-dm (Ask Sunny) is off'; end if;
  if not exists (select 1 from l10.scorecard_auto_weeks where meeting_key = 'bcs-gm') then raise exception 'bcs-gm (Ask Bubbles) is off'; end if;
  if not exists (select 1 from l10.scorecard_auto_weeks where meeting_key = 'leadership') then raise exception 'leadership (Hub) is off'; end if;
end $$;

-- A meeting added later is switched on by itself.
insert into l10.meetings (key, name, team, cadence) values ('test-new', 'Test L10', 'Test team', 'Fridays · 60 min');
do $$ begin
  if not exists (select 1 from l10.scorecard_auto_weeks where meeting_key = 'test-new') then raise exception 'a new meeting is not switched on'; end if;
end $$;

-- Nobody reaches the trigger function through the API.
set role authenticated;
do $$ begin
  perform l10._scorecard_auto_weeks_for_new_meeting();
  raise exception 'the trigger function is callable';
exception when insufficient_privilege then null;
end $$;
reset role;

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
