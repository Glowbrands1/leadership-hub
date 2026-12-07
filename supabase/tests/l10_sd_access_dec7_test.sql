-- SD L10 access (20261230120000). SYNTHETIC accounts only. Run after every L10 migration
-- (supabase/tests/run_l10_partner_tests.sh). Every check raises on failure.
--
-- Madeline, 7 Dec 2026: "can you please give sarah cotton access all SD L10 meetings in ask sunny, and remove Sydney
-- young as a user on NE Central?" and "they also cannot see the updated sd meeting names".
\set ON_ERROR_STOP on
\o /dev/null

-- dm: the Omaha NE DM, found by person_names (she already holds the Omaha NE role).
-- sd: the NE Central SD, found by her display name only (no person_names row), with an unrelated role that must stay.
-- other: another NE Central SD, who keeps the meeting.
-- Supabase Auth keeps the sign-in name here; the local stub has no such column.
alter table auth.users add column if not exists raw_user_meta_data jsonb;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000e1', 'sc-dm@example.test', now(), '{}'),
  ('00000000-0000-0000-0000-0000000000e2', 'sy-sd@example.test', now(), '{"full_name": "Sydney Young"}'),
  ('00000000-0000-0000-0000-0000000000e3', 'kb-sd@example.test', now(), '{"full_name": "Kivryn Belville"}');
insert into app.person_names (user_id, name) values ('00000000-0000-0000-0000-0000000000e1', 'Sarah Cotton');
insert into app.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000e1', 'meeting_stc_sd_two'),
  ('00000000-0000-0000-0000-0000000000e2', 'meeting_stc_sd_one'),
  ('00000000-0000-0000-0000-0000000000e2', 'meeting_maintenance'),
  ('00000000-0000-0000-0000-0000000000e3', 'meeting_stc_sd_one');

\ir ../migrations/20261230120000_l10_sd_access_dec7.sql

do $$
declare w jsonb;
begin
  -- Sarah opens all three SD L10s, by their area names, in Ask Sunny.
  w := public.l10_partner_whoami('ask-sunny', 'sc-dm@example.test');
  if (select jsonb_agg(m ->> 'name' order by m ->> 'key') from jsonb_array_elements(w -> 'meetings') m where m ->> 'key' like 'stc-sd-%')
     <> '["NE Central SD L10", "Kansas City SD L10", "Omaha NE SD L10"]'::jsonb then
    raise exception 'Sarah''s SD meetings: %', w -> 'meetings';
  end if;
  -- Sydney no longer opens NE Central (by role or by the attendee list); her other role stays.
  if app.has_role_for('00000000-0000-0000-0000-0000000000e2', 'meeting_stc_sd_one') then raise exception 'Sydney still opens NE Central'; end if;
  if not exists (select 1 from app.user_roles where user_id = '00000000-0000-0000-0000-0000000000e2' and role = 'meeting_maintenance') then
    raise exception 'an unrelated role was removed';
  end if;
  if exists (select 1 from l10.meeting_members where name = 'Sydney Young') then raise exception 'Sydney still listed'; end if;
  -- The other SD keeps NE Central; Sarah is not added to the other districts' attendee lists.
  if not app.has_role_for('00000000-0000-0000-0000-0000000000e3', 'meeting_stc_sd_one') then raise exception 'other SD lost NE Central'; end if;
  if exists (select 1 from l10.meeting_members where name = 'Sarah Cotton' and meeting_key in ('stc-sd-one', 'stc-sd-three')) then
    raise exception 'Sarah added to an attendee list';
  end if;
end $$;

-- Running it once more changes nothing.
\ir ../migrations/20261230120000_l10_sd_access_dec7.sql
do $$ begin
  if (select count(*) from app.user_roles where user_id = '00000000-0000-0000-0000-0000000000e1') <> 3 then raise exception 're-run: Sarah''s roles'; end if;
end $$;
