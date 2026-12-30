-- The People page (20270115120000). SYNTHETIC accounts. Every check raises on failure.
\set ON_ERROR_STOP on
\o /dev/null

alter table auth.users add column if not exists raw_user_meta_data jsonb;
alter table auth.users add column if not exists last_sign_in_at timestamptz;
create table if not exists app.profiles (user_id uuid primary key references auth.users (id) on delete cascade, display_name text not null);
\ir ../migrations/20270115120000_people_page.sql

insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000e1', 'boss@example.test', now(), '{"full_name": "Page Boss"}'),
  ('00000000-0000-0000-0000-0000000000e2', 'two@example.test', now(), '{"full_name": "Page Two"}'),
  ('00000000-0000-0000-0000-0000000000e3', 'plain@example.test', now(), '{"full_name": "Page Plain"}');
insert into app.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000e1', 'hub_admin'), ('00000000-0000-0000-0000-0000000000e2', 'salon_viewer');

create function pg_temp.as_user(p uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, false) $$;
create function pg_temp.refused(p_sql text, p_code text) returns void language plpgsql as $$
declare c text;
begin
  begin execute p_sql; exception when others then get stacked diagnostics c = returned_sqlstate; end;
  if c is distinct from p_code then raise exception 'expected % from %, got %', p_code, p_sql, c; end if;
end $$;
create function pg_temp.person(p uuid) returns jsonb language sql as $$
  select x from jsonb_array_elements(public.people_list() -> 'people') x where x ->> 'id' = p::text $$;

-- Nobody but a hub admin, for any of it.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e2');
set role authenticated;
select pg_temp.refused('select public.people_list()', '42501');
select pg_temp.refused($q$select public.people_save('00000000-0000-0000-0000-0000000000e2', null, array['hub_admin'], null, null)$q$, '42501');
select pg_temp.refused($q$select public.people_set_disabled('00000000-0000-0000-0000-0000000000e1', true)$q$, '42501');
select pg_temp.refused($q$select public.people_note_password('00000000-0000-0000-0000-0000000000e1')$q$, '42501');
select pg_temp.refused('select * from app.people_changes', '42501');
select pg_temp.refused($q$select app._person_state('00000000-0000-0000-0000-0000000000e1')$q$, '42501');
reset role; set role anon;
select pg_temp.refused('select public.people_list()', '42501');
reset role;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
set role authenticated;
select public.people_save('00000000-0000-0000-0000-0000000000e2', null, array['salon_viewer', 'salon_editor'], '{"stc-dm": "attends", "bcs-dm": "opens"}', array[' Two.Other@Example.test ']);
do $$
declare p jsonb := pg_temp.person('00000000-0000-0000-0000-0000000000e2');
begin
  if p -> 'roles' <> '["salon_editor", "salon_viewer"]' or p -> 'meetings' <> '{"stc-dm": "attends", "bcs-dm": "opens"}'
     or p -> 'emails' <> '["two.other@example.test"]' then raise exception 'saved: %', p; end if;
  if not exists (select 1 from public.l10_attendee_additions() a where a.meeting_key = 'stc-dm' and a.name = 'Page Two') then raise exception 'not on the shown list'; end if;
end $$;

-- They can now open the meeting and are on its people list; a plain person still cannot.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e2');
do $$ begin
  if not exists (select 1 from public.l10_my_meetings() m where m.key = 'stc-dm') then raise exception 'cannot open the meeting'; end if;
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');

-- A rename keeps them on the list; two accounts never share a name or an email.
select public.people_save('00000000-0000-0000-0000-0000000000e2', 'Page Second', null, null, null);
do $$ begin
  if pg_temp.person('00000000-0000-0000-0000-0000000000e2') -> 'meetings' ->> 'stc-dm' <> 'attends' then raise exception 'the rename took them off'; end if;
end $$;
select pg_temp.refused($q$select public.people_save('00000000-0000-0000-0000-0000000000e3', 'page two', null, null, null)$q$, 'PE002');
-- A new login made with someone's name (it already carries the name when it is saved) is refused too.
reset role;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000e9', 'copy@example.test', now(), '{"full_name": "Page Two"}');
set role authenticated;
select pg_temp.refused($q$select public.people_save('00000000-0000-0000-0000-0000000000e9', 'Page Two', array['salon_viewer'], null, null)$q$, 'PE002');
reset role;
delete from auth.users where id = '00000000-0000-0000-0000-0000000000e9';
set role authenticated;
select pg_temp.refused($q$select public.people_save('00000000-0000-0000-0000-0000000000e3', null, null, null, array['two@example.test'])$q$, 'PE005');
select pg_temp.refused($q$select public.people_save('00000000-0000-0000-0000-0000000000e3', null, null, null, array['two.other@example.test'])$q$, 'PE005');

-- All or nothing, and the refusals.
select pg_temp.refused($q$select public.people_save('00000000-0000-0000-0000-0000000000e3', null, array['salon_viewer'], '{"nope": "attends"}', null)$q$, '22023');
select pg_temp.refused($q$select public.people_save('00000000-0000-0000-0000-0000000000e3', null, array['meeting_stc_dm'], null, null)$q$, '22023');
select pg_temp.refused($q$select public.people_save('00000000-0000-0000-0000-0000000000e1', null, array['salon_viewer'], null, null)$q$, 'PE003');
select pg_temp.refused($q$select public.people_set_disabled('00000000-0000-0000-0000-0000000000e1', true)$q$, 'PE003');
do $$ begin
  if pg_temp.person('00000000-0000-0000-0000-0000000000e3') -> 'roles' <> '[]' then raise exception 'half a change was saved'; end if;
end $$;

-- Off a meeting's list but still able to open it, then neither.
select public.people_save('00000000-0000-0000-0000-0000000000e2', null, null, '{"stc-dm": "opens"}', null);
do $$ begin
  if pg_temp.person('00000000-0000-0000-0000-0000000000e2') -> 'meetings' ->> 'stc-dm' <> 'opens' then raise exception 'opens'; end if;
end $$;
select public.people_save('00000000-0000-0000-0000-0000000000e2', null, null, '{"stc-dm": "none"}', null);
do $$ begin
  if pg_temp.person('00000000-0000-0000-0000-0000000000e2') -> 'meetings' <> '{"bcs-dm": "opens"}' then raise exception 'none'; end if;
end $$;
select public.people_save('00000000-0000-0000-0000-0000000000e2', null, null, '{"stc-dm": "attends"}', null);

-- Off and on again: no access at all meanwhile, then exactly what they had.
create temp table held as select pg_temp.person('00000000-0000-0000-0000-0000000000e2') as p;
select public.people_set_disabled('00000000-0000-0000-0000-0000000000e2', true);
select public.people_set_disabled('00000000-0000-0000-0000-0000000000e2', true);
select pg_temp.refused($q$select public.people_save('00000000-0000-0000-0000-0000000000e2', null, array['hub_admin'], null, null)$q$, 'PE001');
do $$
declare p jsonb := pg_temp.person('00000000-0000-0000-0000-0000000000e2');
begin
  if p -> 'roles' <> '[]' or p -> 'meetings' <> '{}' or not (p ->> 'disabled')::boolean then raise exception 'still has access: %', p; end if;
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e2');
do $$ begin
  if exists (select 1 from public.l10_my_meetings()) or exists (select 1 from app.user_roles) then raise exception 'a disabled person can still open something'; end if;
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select public.people_set_disabled('00000000-0000-0000-0000-0000000000e2', false);
do $$ begin
  if pg_temp.person('00000000-0000-0000-0000-0000000000e2') <> (select p from held) then raise exception 'not put back as it was: %', pg_temp.person('00000000-0000-0000-0000-0000000000e2'); end if;
end $$;
select public.people_note_password('00000000-0000-0000-0000-0000000000e2');
reset role;

do $$ begin
  if (select array_agg(what order by id) from app.people_changes) <> array['saved', 'saved', 'saved', 'saved', 'saved', 'disabled', 'enabled', 'password'] then
    raise exception 'the record: %', (select array_agg(what order by id) from app.people_changes); end if;
  if exists (select 1 from app.people_changes where actor_id <> '00000000-0000-0000-0000-0000000000e1') then raise exception 'actor'; end if;
end $$;
\o
select 'ok people_page_test';
