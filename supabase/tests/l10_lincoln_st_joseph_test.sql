-- The Lincoln salons join the Omaha NE SD L10 and St. Joseph leaves it (20270114120000). SYNTHETIC accounts and figures.
-- Run after every L10 migration (supabase/tests/run_l10_partner_tests.sh). Every check raises on failure.
\set ON_ERROR_STOP on
\o /dev/null

alter table auth.users add column if not exists raw_user_meta_data jsonb;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000f1', 'lin@example.test', now(), '{"full_name": "Taylor Garcia"}'),
  ('00000000-0000-0000-0000-0000000000f2', 'stj@example.test', now(), '{"full_name": "Kylie Burt"}'),
  ('00000000-0000-0000-0000-0000000000f3', 'man@example.test', now(), '{"full_name": "Kivryn Belville"}');
insert into app.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000f1', 'meeting_stc_sd_one'),
  ('00000000-0000-0000-0000-0000000000f2', 'meeting_stc_sd_two'),
  ('00000000-0000-0000-0000-0000000000f3', 'meeting_stc_sd_one');

-- NE Central is one week behind Omaha NE, so the values must move by week ending and not by position.
insert into l10.meeting_state (meeting_key, version, data) values
  ('stc-sd-one', 7, '{"weekEndings": ["12/13/2026", "12/20/2026"], "todos": [{"id": "t1"}], "scorecard": [
     {"id": "m", "metric": "Manhattan · PPTA", "owner": "Madeline Patterson", "weeks": [1, 2]},
     {"id": "l", "metric": "Lincoln 27th · PPTA", "owner": "Madeline Patterson", "goal": "5", "weeks": [null, 4]}]}'),
  ('stc-sd-two', 3, '{"weekEndings": ["12/20/2026", "12/27/2026"], "scorecard": [
     {"id": "o", "metric": "Omaha Maple · PPTA", "owner": "Sarah Cotton", "weeks": [5, 6]},
     {"id": "j", "metric": "St. Joseph · PPTA", "owner": "Sarah Cotton", "weeks": [7, 8]}]}'),
  ('stc-sd-three', 4, '{"weekEndings": ["12/20/2026", "12/27/2026"], "scorecard": [
     {"id": "k", "metric": "Lawrence · PPTA", "owner": "Shelley Harrison", "weeks": [9, 10]}]}')
on conflict (meeting_key) do update set version = excluded.version, data = excluded.data;

-- A figure for a week Omaha NE does not have (12/13) stops the update instead of being dropped.
begin;
update l10.meeting_state set data = jsonb_set(data, '{scorecard,1,weeks}', '[3, 4]') where meeting_key = 'stc-sd-one';
\set ON_ERROR_STOP off
\ir ../migrations/20270114120000_l10_lincoln_st_joseph_districts.sql
\set ON_ERROR_STOP on
rollback;
do $$ begin
  if (select version from l10.meeting_state where meeting_key = 'stc-sd-one') <> 7 or not exists (select 1 from l10.meeting_members where meeting_key = 'stc-sd-one' and name = 'Taylor Garcia') then
    raise exception 'the refused update changed something';
  end if;
end $$;

-- Taken off the Omaha NE list before the update runs, as the Woven job did on 30 Dec 2026.
delete from l10.meeting_members where meeting_key = 'stc-sd-two' and name = 'Courtnee Bond';
insert into l10.attendee_removals (meeting_key, name) values ('stc-sd-two', 'Courtnee Bond');

\ir ../migrations/20270114120000_l10_lincoln_st_joseph_districts.sql
-- Running it once more changes nothing.
\ir ../migrations/20270114120000_l10_lincoln_st_joseph_districts.sql

do $$
declare one jsonb; two jsonb; three jsonb;
begin
  select data into one from l10.meeting_state where meeting_key = 'stc-sd-one';
  select data into two from l10.meeting_state where meeting_key = 'stc-sd-two';
  select data into three from l10.meeting_state where meeting_key = 'stc-sd-three';
  if (select jsonb_agg(r ->> 'id') from jsonb_array_elements(one -> 'scorecard') r) <> '["m"]' then raise exception 'NE Central: %', one; end if;
  if one -> 'todos' <> '[{"id": "t1"}]' then raise exception 'NE Central to-dos changed'; end if;
  if (select jsonb_agg(r ->> 'id' order by o) from jsonb_array_elements(two -> 'scorecard') with ordinality x(r, o)) <> '["o", "l"]' then raise exception 'Omaha NE: %', two; end if;
  if two -> 'scorecard' -> 1 <> '{"id": "l", "metric": "Lincoln 27th · PPTA", "owner": "Sarah Cotton", "goal": "5", "weeks": [4, null]}' then
    raise exception 'Lincoln row: %', two -> 'scorecard' -> 1;
  end if;
  if three -> 'scorecard' -> 1 <> '{"id": "j", "metric": "St. Joseph · PPTA", "owner": "Madeline Patterson", "weeks": [7, 8]}' then
    raise exception 'St. Joseph row: %', three -> 'scorecard' -> 1;
  end if;
  -- The pages as they were are kept.
  if not exists (select 1 from l10.meeting_state_history where meeting_key = 'stc-sd-one' and version = 7 and data::text like '%Lincoln 27th%') then
    raise exception 'NE Central history';
  end if;
  if (select version from l10.meeting_state where meeting_key = 'stc-sd-one') <> 8 or (select version from l10.meeting_state where meeting_key = 'stc-sd-two') <> 5 then
    raise exception 'versions';
  end if;

  if app.has_role_for('00000000-0000-0000-0000-0000000000f1', 'meeting_stc_sd_one') or not app.has_role_for('00000000-0000-0000-0000-0000000000f1', 'meeting_stc_sd_two') then raise exception 'Lincoln SD'; end if;
  if app.has_role_for('00000000-0000-0000-0000-0000000000f2', 'meeting_stc_sd_two') or not app.has_role_for('00000000-0000-0000-0000-0000000000f2', 'meeting_stc_sd_three') then raise exception 'St. Joseph ASD'; end if;
  if not app.has_role_for('00000000-0000-0000-0000-0000000000f3', 'meeting_stc_sd_one') or app.has_role_for('00000000-0000-0000-0000-0000000000f3', 'meeting_stc_sd_two') then raise exception 'Manhattan SD changed'; end if;
  if (select count(*) from l10.meeting_archive where meeting_key in ('crunch', 'hr')) <> 2 or (select count(*) from l10.meeting_archive) <> 2 then raise exception 'archive'; end if;
  if exists (select 1 from l10.meeting_members where meeting_key = 'stc-sd-two' and name = 'Courtnee Bond') then raise exception 'a removed attendee was put back'; end if;
  if not exists (select 1 from l10.meeting_members where meeting_key = 'stc-sd-two' and name = 'Taylor Garcia') then raise exception 'Lincoln attendee missing'; end if;
end $$;
delete from l10.attendee_removals where meeting_key = 'stc-sd-two' and name = 'Courtnee Bond';
