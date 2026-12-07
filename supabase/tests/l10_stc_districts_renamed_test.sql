-- STC districts renamed and a departed DM off the L10s (20261228120000). SYNTHETIC accounts only. Run after every L10
-- migration (supabase/tests/run_l10_partner_tests.sh). Every check raises on failure.
--
-- Pau, 7 Dec 2026: "Rachael Dugan is no longer employed with the company. Her district name can be updated to NE
-- Central, Sarahs can be updated to Omaha NE, Shelleys can be renamed Kansas City."
\set ON_ERROR_STOP on
\o /dev/null

-- gone: the departed DM's account (her name on it, her two meeting roles, and an unrelated role that must stay).
-- other: another STC DM, whose role must stay.
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000d1', 'rd-gone@example.test', now()),
  ('00000000-0000-0000-0000-0000000000d2', 'rd-other@example.test', now());
insert into app.person_names (user_id, name) values ('00000000-0000-0000-0000-0000000000d1', 'Rachael Dugan');
insert into app.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000d1', 'meeting_stc_dm'),
  ('00000000-0000-0000-0000-0000000000d1', 'meeting_stc_sd_one'),
  ('00000000-0000-0000-0000-0000000000d1', 'meeting_maintenance'),
  ('00000000-0000-0000-0000-0000000000d2', 'meeting_stc_dm');

-- The migration already ran with no such account; run it again now that there is one (it is safe to re-run).
\ir ../migrations/20261228120000_l10_stc_districts_renamed.sql

do $$
declare got text;
begin
  select string_agg(name, ' | ' order by key) into got from l10.meetings where key like 'stc-sd-%';
  if got is distinct from 'NE Central SD L10 | Kansas City SD L10 | Omaha NE SD L10' then raise exception 'names: %', got; end if;
  select team into got from l10.meetings where key = 'stc-sd-two';
  if got is distinct from 'STC Salon Directors · Omaha NE district' then raise exception 'team: %', got; end if;
  if exists (select 1 from l10.meeting_members where name = 'Rachael Dugan') then raise exception 'Rachael Dugan still listed'; end if;
  if not exists (select 1 from l10.meeting_members where meeting_key = 'stc-sd-one' and name = 'Kivryn Belville') then raise exception 'NE Central lost its SDs'; end if;
  if (select count(*) from l10.meeting_members where meeting_key = 'stc-dm') <> 2 then raise exception 'stc-dm members'; end if;
  select string_agg(role::text, ',' order by role::text) into got from app.user_roles where user_id = '00000000-0000-0000-0000-0000000000d1';
  if got is distinct from 'meeting_maintenance' then raise exception 'departed roles left: %', got; end if;
  if not exists (select 1 from app.user_roles where user_id = '00000000-0000-0000-0000-0000000000d2' and role = 'meeting_stc_dm') then raise exception 'other DM lost her role'; end if;
  if l10.user_can_open('00000000-0000-0000-0000-0000000000d1', 'stc-sd-one') then raise exception 'departed DM still opens NE Central'; end if;
end $$;
