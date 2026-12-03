-- Limited Hub scope (20261227120000). SYNTHETIC data only.
-- Group A: salon_viewer. Group B: salon_viewer + meeting_maintenance.
-- Admins and leadership keep the wide calendar, the team question log and the full directory.
\set ON_ERROR_STOP on
\o /dev/null

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-00000000aa01', 'kim@example.test', now()),
  ('00000000-0000-0000-0000-00000000aa02', 'cory@example.test', now()),
  ('00000000-0000-0000-0000-00000000aa03', 'jon@example.test', now()),
  ('00000000-0000-0000-0000-00000000aa04', 'caden@example.test', now()),
  ('00000000-0000-0000-0000-00000000aa05', 'tiffany@example.test', now()),
  ('00000000-0000-0000-0000-00000000aa06', 'marissa@example.test', now()),
  ('00000000-0000-0000-0000-00000000aa07', 'pau@example.test', now());

insert into app.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-00000000aa01', 'salon_viewer'),
  ('00000000-0000-0000-0000-00000000aa02', 'salon_viewer'),
  ('00000000-0000-0000-0000-00000000aa02', 'meeting_maintenance'),
  ('00000000-0000-0000-0000-00000000aa03', 'meeting_maintenance'),
  ('00000000-0000-0000-0000-00000000aa05', 'salon_viewer'),
  ('00000000-0000-0000-0000-00000000aa06', 'salon_viewer'),
  ('00000000-0000-0000-0000-00000000aa06', 'meeting_leadership'),
  ('00000000-0000-0000-0000-00000000aa07', 'hub_admin');

insert into app.profiles (user_id, display_name) values
  ('00000000-0000-0000-0000-00000000aa01', 'Kim Keller'),
  ('00000000-0000-0000-0000-00000000aa02', 'Cory Frasier'),
  ('00000000-0000-0000-0000-00000000aa03', 'Jon Baumgartner'),
  ('00000000-0000-0000-0000-00000000aa04', 'Caden'),
  ('00000000-0000-0000-0000-00000000aa05', 'Tiffany Adkins'),
  ('00000000-0000-0000-0000-00000000aa06', 'Marissa Lempka'),
  ('00000000-0000-0000-0000-00000000aa07', 'Pau Admin');

insert into app.assistant_questions (user_id, asked_by, question, outcome) values
  ('00000000-0000-0000-0000-00000000aa01', 'Kim Keller', 'kim question', 'answered'),
  ('00000000-0000-0000-0000-00000000aa02', 'Cory Frasier', 'cory question', 'answered'),
  ('00000000-0000-0000-0000-00000000aa06', 'Marissa Lempka', 'marissa question', 'answered');

create function pg_temp.as_user(uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, false);
end $$;
create function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'FAILED: %', what; end if; end $$;
create function pg_temp.keys(r jsonb) returns text[] language sql as $$
  select coalesce(array_agg(distinct e ->> 'key' order by e ->> 'key'), '{}') from jsonb_array_elements(r) e $$;
create function pg_temp.name_count(j json) returns integer language sql as $$
  select count(*)::integer from json_object_keys(j) $$;

\set KIM '00000000-0000-0000-0000-00000000aa01'
\set CORY '00000000-0000-0000-0000-00000000aa02'
\set JON '00000000-0000-0000-0000-00000000aa03'
\set CADEN '00000000-0000-0000-0000-00000000aa04'
\set TIFFANY '00000000-0000-0000-0000-00000000aa05'
\set MARISSA '00000000-0000-0000-0000-00000000aa06'
\set PAU '00000000-0000-0000-0000-00000000aa07'

-- The week of Mon 30 Nov 2026: Leadership and STC DM (Mon), BCS DM and BCS GM (Tue), Maintenance (Wed).
set role authenticated;

-- 1. Calendar. Group A: no L10s. Group B: Maintenance only. Leadership, a meetings-only
--    maintenance person, and an admin still see every L10 name.
select pg_temp.as_user(:'KIM');
select pg_temp.check(jsonb_array_length(public.l10_my_calendar('2026-11-30', '2026-12-06')) = 0, 'group A calendar is empty');

select pg_temp.as_user(:'CORY');
select pg_temp.check(pg_temp.keys(public.l10_my_calendar('2026-11-30', '2026-12-06')) = array['maintenance'], 'group B calendar is maintenance only');

select pg_temp.as_user(:'MARISSA');
select pg_temp.check(pg_temp.keys(public.l10_my_calendar('2026-11-30', '2026-12-06')) @> array['bcs-dm', 'bcs-gm', 'leadership', 'maintenance', 'stc-dm'], 'leadership still sees every L10 name');

select pg_temp.as_user(:'JON');
select pg_temp.check(pg_temp.keys(public.l10_my_calendar('2026-11-30', '2026-12-06')) @> array['leadership', 'maintenance'], 'meetings-only maintenance still sees other L10 names');

select pg_temp.as_user(:'PAU');
select pg_temp.check(pg_temp.keys(public.l10_my_calendar('2026-11-30', '2026-12-06')) @> array['bcs-dm', 'bcs-gm', 'leadership', 'maintenance', 'stc-dm'], 'admin still sees every L10');

-- 2. Question log. Limited people see only their own. Leadership and admin see the team's.
select pg_temp.as_user(:'KIM');
select pg_temp.check((select count(*) from public.assistant_list_questions(50, null, null)) = 1, 'group A sees one question');
select pg_temp.check(not exists (select 1 from app.assistant_questions where question = 'marissa question'), 'group A cannot read leadership questions');

select pg_temp.as_user(:'CORY');
select pg_temp.check((select count(*) from app.assistant_questions) = 1 and exists (select 1 from app.assistant_questions where question = 'cory question'), 'group B sees only their question');

select pg_temp.as_user(:'MARISSA');
select pg_temp.check((select count(*) from app.assistant_questions) = 3, 'leadership still reads the team log');

select pg_temp.as_user(:'PAU');
select pg_temp.check((select count(*) from app.assistant_questions) = 3, 'admin still reads the team log');

select pg_temp.as_user(:'JON');
select pg_temp.check((select count(*) from app.assistant_questions) = 3, 'a meetings-only person still reads the team log');

-- 3. Directory. Group A: own name. Group B: own name plus Maintenance people (role holders and listed names).
--    Leadership and admin: every name. A meetings-only person still cannot open the directory.
select pg_temp.as_user(:'KIM');
select pg_temp.check((select count(*) from app.profiles) = 1, 'group A profile rows');
select pg_temp.check(pg_temp.name_count(public.hub_display_names()) = 1, 'group A directory is one name');
select pg_temp.check(public.hub_display_names() ->> :'KIM' = 'Kim Keller', 'group A sees their own name');

select pg_temp.as_user(:'TIFFANY');
select pg_temp.check(pg_temp.name_count(public.hub_display_names()) = 1 and public.hub_display_names() ->> :'TIFFANY' = 'Tiffany Adkins', 'another salon viewer sees only themself');

select pg_temp.as_user(:'CORY');
-- Marissa is on the Maintenance attendee list, so her name is one Group B needs. Kim, Tiffany and Pau are not.
select pg_temp.check(
  (select array_agg(display_name order by display_name) from app.profiles) = array['Caden', 'Cory Frasier', 'Jon Baumgartner', 'Marissa Lempka'],
  'group B sees maintenance people only');
select pg_temp.check(not exists (select 1 from app.profiles where display_name in ('Kim Keller', 'Tiffany Adkins', 'Pau Admin')), 'group B does not see the rest of the directory');

select pg_temp.as_user(:'MARISSA');
select pg_temp.check(pg_temp.name_count(public.hub_display_names()) = 7, 'leadership still sees the full directory');

select pg_temp.as_user(:'PAU');
select pg_temp.check((select count(*) from app.profiles) = 7, 'admin still sees the full directory');

reset role;
set role authenticated;
select pg_temp.as_user(:'JON');
do $$
begin
  perform public.hub_display_names();
  raise exception 'meetings-only person opened the directory';
exception when insufficient_privilege then
  null;
end $$;

reset role;
\o
select 'limited_hub_scope_test passed';
