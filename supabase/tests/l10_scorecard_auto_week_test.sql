-- Scorecard week added every Sunday (20261231120000). SYNTHETIC data only. Run after local_supabase_stub.sql and every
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

-- The BCS DM L10 is switched on; nobody can reach the job or its list through the API.
-- Changed on purpose by 20270101120000 (Pau, 14 Dec 2026: "all meetings"): every meeting is on the list now, so this no
-- longer checks that bcs-dm is the only one. stc-dm is taken off here to keep checking that a meeting off the list is
-- left alone (l10_scorecard_auto_week_all_test checks every meeting).
do $$ begin
  if not exists (select 1 from l10.scorecard_auto_weeks where meeting_key = 'bcs-dm') then raise exception 'bcs-dm is not switched on'; end if;
end $$;
delete from l10.scorecard_auto_weeks where meeting_key <> 'bcs-dm';
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d1","role":"authenticated"}', false);
select pg_temp.expect_error($$select l10.auto_add_scorecard_weeks()$$, '42501');
select pg_temp.expect_error($$select * from l10.scorecard_auto_weeks$$, '42501');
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
  if l10.auto_add_scorecard_weeks('2026-12-13 06:07Z') <> 1 then raise exception 'expected one meeting to change'; end if;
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
  -- A meeting not on the list is untouched.
  if (select data->'weekEndings' from l10.meeting_state where meeting_key = 'stc-dm') <> '["11/29/2026","12/06/2026"]'::jsonb
    then raise exception 'stc-dm was changed'; end if;
end $$;

-- Running again the same Sunday (or later that week) adds nothing.
do $$ begin
  if l10.auto_add_scorecard_weeks('2026-12-13 18:00Z') <> 0 then raise exception 'second run added a week'; end if;
  if l10.auto_add_scorecard_weeks('2026-12-18 18:00Z') <> 0 then raise exception 'mid-week run added a week'; end if;
  if (select version from l10.meeting_state where meeting_key = 'bcs-dm') <> 2 then raise exception 'saved again'; end if;
end $$;

-- Someone already pressed "+ Add week" before Sunday: nothing more is added.
select pg_temp.saved('bcs-dm', (select data || '{"weekEndings":["11/22/2026","11/29/2026","12/06/2026","12/13/2026","12/20/2026"],"weekCount":5}'::jsonb from l10.meeting_state where meeting_key = 'bcs-dm'));
do $$ begin
  if l10.auto_add_scorecard_weeks('2026-12-20 06:07Z') <> 0 then raise exception 'added a week someone already added'; end if;
end $$;

-- Missed Sundays are caught up: 27 Dec and 3 Jan, across the new year.
do $$
declare d jsonb;
begin
  if l10.auto_add_scorecard_weeks('2027-01-03 06:07Z') <> 1 then raise exception 'catch-up did not run'; end if;
  select data into d from l10.meeting_state where meeting_key = 'bcs-dm';
  if d->'weekEndings'->5 <> '"12/27/2026"'::jsonb or d->'weekEndings'->6 <> '"01/03/2027"'::jsonb or jsonb_array_length(d->'weekEndings') <> 7
    then raise exception 'catch-up weeks: %', d->'weekEndings'; end if;
  if jsonb_array_length(d->'scorecard'->0->'weeks') <> 7 then raise exception 'rows not padded: %', d->'scorecard'->0; end if;
end $$;

-- A scorecard with no week endings yet is left alone.
select pg_temp.saved('bcs-dm', '{"scorecard":[]}');
do $$ begin
  if l10.auto_add_scorecard_weeks('2027-01-10 06:07Z') <> 0 then raise exception 'an empty scorecard was changed'; end if;
end $$;

\o
select 'ok l10_scorecard_auto_week_test';
