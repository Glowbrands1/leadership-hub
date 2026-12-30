-- Moving a salon's scorecard rows from the People page (20270116120000). SYNTHETIC accounts and figures. Every check raises.
\set ON_ERROR_STOP on
\o /dev/null

alter table auth.users add column if not exists raw_user_meta_data jsonb;
alter table auth.users add column if not exists last_sign_in_at timestamptz;
create table if not exists app.profiles (user_id uuid primary key references auth.users (id) on delete cascade, display_name text not null);
\ir ../migrations/20270115120000_people_page.sql
\ir ../migrations/20270116120000_people_sd_scorecards.sql

insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000e1', 'boss@example.test', now(), '{"full_name": "Page Boss"}'),
  ('00000000-0000-0000-0000-0000000000e2', 'two@example.test', now(), '{"full_name": "Page Two"}');
insert into app.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000e1', 'hub_admin'), ('00000000-0000-0000-0000-0000000000e2', 'meeting_stc_sd_one');
insert into l10.meeting_state (meeting_key, version, data) values
  ('stc-sd-one', 7, '{"weekEndings": ["12/13/2026", "12/20/2026"], "todos": [{"id": "t1"}], "scorecard": [
     {"id": "n", "metric": "Team total", "weeks": [1, 1]},
     {"id": "m", "metric": "Manhattan · PPTA", "owner": "A", "weeks": [1, 2]},
     {"id": "l", "metric": "Kearney · PPTA", "owner": "A", "goal": "5", "weeks": [3, 4]}]}'),
  ('stc-sd-two', 3, '{"weekEndings": ["12/20/2026", "12/27/2026"], "scorecard": [{"id": "o", "metric": "Omaha Maple · PPTA", "owner": "B", "weeks": [5, 6]}]}')
on conflict (meeting_key) do update set version = excluded.version, data = excluded.data;

create function pg_temp.as_user(p uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, false) $$;
create function pg_temp.refused(p_sql text, p_code text) returns void language plpgsql as $$
declare c text;
begin
  begin execute p_sql; exception when others then get stacked diagnostics c = returned_sqlstate; end;
  if c is distinct from p_code then raise exception 'expected % from %, got %', p_code, p_sql, c; end if;
end $$;

-- Nobody but a hub admin, even someone who runs one of the meetings.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e2');
set role authenticated;
select pg_temp.refused('select public.people_sd_scorecards()', '42501');
select pg_temp.refused($q$select public.people_move_sd_salon('stc-sd-one', 'stc-sd-two', 'Kearney', 'B')$q$, '42501');
reset role; set role anon;
select pg_temp.refused('select public.people_sd_scorecards()', '42501');
reset role;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
set role authenticated;
select pg_temp.refused($q$select public.people_move_sd_salon('stc-sd-one', 'leadership', 'Kearney', 'B')$q$, 'PE006');
select pg_temp.refused($q$select public.people_move_sd_salon('stc-sd-one', 'stc-sd-two', 'Kearney', ' ')$q$, 'PE007');
select pg_temp.refused($q$select public.people_move_sd_salon('stc-sd-one', 'stc-sd-two', 'Team total', 'B')$q$, 'PE009');
select pg_temp.refused($q$select public.people_move_sd_salon('stc-sd-one', 'stc-sd-two', 'Nowhere', 'B')$q$, 'PE009');
do $$
declare s jsonb;
begin
  s := public.people_sd_scorecards();
  if (select x -> 'salons' from jsonb_array_elements(s) x where x ->> 'key' = 'stc-sd-one') <> '["Kearney", "Manhattan"]' then raise exception 'list: %', s; end if;
  if public.people_move_sd_salon('stc-sd-one', 'stc-sd-two', 'Kearney', 'B') <> 1 then raise exception 'moved'; end if;
  s := public.people_sd_scorecards();
  if (select x -> 'salons' from jsonb_array_elements(s) x where x ->> 'key' = 'stc-sd-two') <> '["Kearney", "Omaha Maple"]' then raise exception 'after: %', s; end if;
end $$;
reset role;

do $$
declare one l10.meeting_state; two l10.meeting_state;
begin
  select * into one from l10.meeting_state where meeting_key = 'stc-sd-one';
  select * into two from l10.meeting_state where meeting_key = 'stc-sd-two';
  if (select jsonb_agg(r ->> 'id' order by o) from jsonb_array_elements(one.data -> 'scorecard') with ordinality x(r, o)) <> '["n", "m"]' or one.data -> 'todos' <> '[{"id": "t1"}]' then raise exception 'from: %', one.data; end if;
  -- Matched by week ending: 12/20's 4 lands under 12/20, and 12/27 is empty. 12/13 is only on the first page: it is added.
  if two.data -> 'weekEndings' <> '["12/13/2026", "12/20/2026", "12/27/2026"]' or two.data -> 'scorecard' -> 0 -> 'weeks' <> '[null, 5, 6]' then raise exception 'weeks: %', two.data; end if;
  if two.data -> 'scorecard' -> 1 <> '{"id": "l", "metric": "Kearney · PPTA", "owner": "B", "goal": "5", "weeks": [3, 4, null]}' then raise exception 'to: %', two.data; end if;
  if one.version <> 8 or two.version <> 4 or one.updated_by <> '00000000-0000-0000-0000-0000000000e1' then raise exception 'saved as'; end if;
  if (select count(*) from l10.meeting_state_history where (meeting_key, version) in (('stc-sd-one', 7), ('stc-sd-two', 3))) <> 2 then raise exception 'history'; end if;
end $$;

-- Moved back, the salon has every week it had. Weeks that cannot be put in order move nothing.
set role authenticated;
select public.people_move_sd_salon('stc-sd-two', 'stc-sd-one', 'Kearney', 'A');
reset role;
do $$ begin
  if (select data -> 'scorecard' -> 2 -> 'weeks' from l10.meeting_state where meeting_key = 'stc-sd-one') <> '[3, 4]' then raise exception 'moved back'; end if;
end $$;
update l10.meeting_state set data = jsonb_set(data, '{weekEndings}', '["Week 1", "12/20/2026"]') where meeting_key = 'stc-sd-one';
set role authenticated;
select pg_temp.refused($q$select public.people_move_sd_salon('stc-sd-one', 'stc-sd-two', 'Kearney', 'B')$q$, 'PE011');
reset role;
