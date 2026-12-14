-- Scorecard week added every Sunday (20261231120000; every L10 since 20270101120000). SYNTHETIC data only. Run after local_supabase_stub.sql and every
-- migration (supabase/tests/run_l10_partner_tests.sh). Every check raises on failure.
\set ON_ERROR_STOP on
\o /dev/null

insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000d1', 'w1@example.test');
insert into app.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000d1', 'meeting_bcs_dm'),
  ('00000000-0000-0000-0000-0000000000d1', 'meeting_stc_dm');

create function pg_temp.expect_error(stmt text, code text) returns void language plpgsql as $$
begin
  execute stmt;
  raise exception 'expected error % but the statement succeeded: %', code, stmt;
exception when others then
  if sqlstate <> code then raise exception 'expected % but got % (%): %', code, sqlstate, sqlerrm, stmt; end if;
end $$;
create function pg_temp.saved(key text, doc jsonb) returns void language plpgsql as $$
declare v integer;
begin
  select coalesce((select version from l10.meeting_state where meeting_key = key), 0) into v;
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000d1', 'role', 'authenticated')::text, true);
  perform public.l10_save_meeting(key, v, doc);
  reset role;
end $$;

-- Every L10 now (the owner, 14 Dec 2026: "in all L10s"): the per-meeting list is gone. Nobody can reach the job
-- through the API.
do $$ begin
  if to_regclass('l10.scorecard_auto_weeks') is not null then raise exception 'the per-meeting list should be dropped'; end if;
end $$;
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d1","role":"authenticated"}', false);
select pg_temp.expect_error($$select l10.auto_add_scorecard_weeks()$$, '42501');
reset role;

-- The scorecard as it was on Friday 11 Dec 2026: last column 30 Nov – 6 Dec, one cell marked N/A.
select pg_temp.saved('bcs-dm', '{
  "weekEndings": ["11/22/2026","11/29/2026","12/06/2026"], "weekCount": 3,
  "scorecard": [
    {"id":"m1","metric":"Region Comp %","goalValue":5,"higherIsBetter":true,"weeks":[-9.7,-11.2,null]},
    {"id":"m2","metric":"District Labor %","goalValue":22,"higherIsBetter":false,"weeks":[17.6,18,13.1],"na":[0]}
  ],
  "cascade": "kept as it is"}');
select pg_temp.saved('stc-dm', '{"weekEndings": ["11/29/2026","12/06/2026"], "weekCount": 2, "scorecard": [{"id":"s1","weeks":[1,2]}]}');

-- Saturday 12 Dec, 23:00 Central: not Sunday yet, nothing changes.
do $$ begin
  if l10.auto_add_scorecard_weeks('2026-12-13 05:00Z') <> 0 then raise exception 'a week was added before Sunday'; end if;
  if (select version from l10.meeting_state where meeting_key = 'bcs-dm') <> 1 then raise exception 'saved before Sunday'; end if;
end $$;

-- Sunday 13 Dec, 00:07 Central (the scheduled run): the 7 Dec – 13 Dec column is added, as "+ Add week" would.
do $$
declare d jsonb;
begin
  -- Two meetings change now (was one: until 20270101120000 only bcs-dm was switched on).
  if l10.auto_add_scorecard_weeks('2026-12-13 06:07Z') <> 2 then raise exception 'expected bcs-dm and stc-dm to change'; end if;
  select data into d from l10.meeting_state where meeting_key = 'bcs-dm';
  if d->'weekEndings' <> '["11/22/2026","11/29/2026","12/06/2026","12/13/2026"]'::jsonb then raise exception 'week endings: %', d->'weekEndings'; end if;
  if d->'weekCount' <> '4'::jsonb then raise exception 'weekCount: %', d->'weekCount'; end if;
  if d->'scorecard'->0->'weeks' <> '[-9.7,-11.2,null,null]'::jsonb then raise exception 'row 1: %', d->'scorecard'->0; end if;
  if d->'scorecard'->1 <> '{"id":"m2","metric":"District Labor %","goalValue":22,"higherIsBetter":false,"weeks":[17.6,18,13.1,null],"na":[0]}'::jsonb
    then raise exception 'row 2: %', d->'scorecard'->1; end if;
  if d->>'cascade' <> 'kept as it is' then raise exception 'other fields lost'; end if;
  if (select version from l10.meeting_state where meeting_key = 'bcs-dm') <> 2 then raise exception 'version not bumped'; end if;
  if (select updated_by from l10.meeting_state where meeting_key = 'bcs-dm') is not null then raise exception 'saved as a person'; end if;
  if not exists (select 1 from l10.meeting_state_history where meeting_key = 'bcs-dm' and version = 1 and data->'weekCount' = '3'::jsonb)
    then raise exception 'the replaced version was not kept'; end if;
  -- Every L10 gets it, not only the BCS DM L10 (this check said "stc-dm untouched" until 20270101120000).
  if (select data->'weekEndings' from l10.meeting_state where meeting_key = 'stc-dm') <> '["11/29/2026","12/06/2026","12/13/2026"]'::jsonb
    then raise exception 'stc-dm week endings: %', (select data->'weekEndings' from l10.meeting_state where meeting_key = 'stc-dm'); end if;
  if (select data->'scorecard'->0->'weeks' from l10.meeting_state where meeting_key = 'stc-dm') <> '[1,2,null]'::jsonb
    then raise exception 'stc-dm row not padded'; end if;
end $$;

-- Running again the same Sunday (or later that week) adds nothing.
do $$ begin
  if l10.auto_add_scorecard_weeks('2026-12-13 18:00Z') <> 0 then raise exception 'second run added a week'; end if;
  if l10.auto_add_scorecard_weeks('2026-12-18 18:00Z') <> 0 then raise exception 'mid-week run added a week'; end if;
  if (select version from l10.meeting_state where meeting_key = 'bcs-dm') <> 2 then raise exception 'saved again'; end if;
end $$;

-- Someone already pressed "+ Add week" before Sunday: nothing more is added.
select pg_temp.saved('bcs-dm', (select data || '{"weekEndings":["11/22/2026","11/29/2026","12/06/2026","12/13/2026","12/20/2026"],"weekCount":5}'::jsonb from l10.meeting_state where meeting_key = 'bcs-dm'));
-- Checked on bcs-dm's own version: stc-dm does get 20 Dec that run, so the count is no longer 0.
do $$
declare v integer := (select version from l10.meeting_state where meeting_key = 'bcs-dm');
begin
  perform l10.auto_add_scorecard_weeks('2026-12-20 06:07Z');
  if (select version from l10.meeting_state where meeting_key = 'bcs-dm') <> v then raise exception 'added a week someone already added'; end if;
end $$;

-- Missed Sundays are caught up: 27 Dec and 3 Jan, across the new year.
do $$
declare d jsonb;
begin
  -- bcs-dm and stc-dm both missed 20 and 27 Dec / 3 Jan (stc-dm since 13 Dec).
  if l10.auto_add_scorecard_weeks('2027-01-03 06:07Z') <> 2 then raise exception 'catch-up did not run'; end if;
  select data into d from l10.meeting_state where meeting_key = 'bcs-dm';
  if d->'weekEndings'->5 <> '"12/27/2026"'::jsonb or d->'weekEndings'->6 <> '"01/03/2027"'::jsonb or jsonb_array_length(d->'weekEndings') <> 7
    then raise exception 'catch-up weeks: %', d->'weekEndings'; end if;
  if jsonb_array_length(d->'scorecard'->0->'weeks') <> 7 then raise exception 'rows not padded: %', d->'scorecard'->0; end if;
end $$;

-- A meeting far behind (the Maintenance L10 stopped at 9 Aug 2026) is caught up in one run, 18 weeks.
select pg_temp.saved('stc-dm', '{"weekEndings": ["08/02/2026","08/09/2026"], "weekCount": 2, "scorecard": [{"id":"s1","weeks":[1,2]}]}');
do $$
declare d jsonb;
begin
  if l10.auto_add_scorecard_weeks('2026-12-13 06:07Z') <> 1 then raise exception 'the far-behind meeting was not caught up'; end if;
  select data into d from l10.meeting_state where meeting_key = 'stc-dm';
  if jsonb_array_length(d->'weekEndings') <> 20 or d->'weekEndings'->19 <> '"12/13/2026"'::jsonb then raise exception 'catch-up: %', d->'weekEndings'; end if;
  if jsonb_array_length(d->'scorecard'->0->'weeks') <> 20 or d->'weekCount' <> '20'::jsonb then raise exception 'not padded to 20'; end if;
end $$;

-- A scorecard with no week endings yet is left alone.
select pg_temp.saved('bcs-dm', '{"scorecard":[]}');
do $$ begin
  -- Checked on the meeting itself: the other meetings now move on that Sunday too (the count is no longer 0).
  perform l10.auto_add_scorecard_weeks('2027-01-10 06:07Z');
  if (select data from l10.meeting_state where meeting_key = 'bcs-dm') <> '{"scorecard":[]}'::jsonb then raise exception 'an empty scorecard was changed'; end if;
end $$;

\o
select 'ok l10_scorecard_auto_week_test';
