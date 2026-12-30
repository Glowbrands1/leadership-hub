-- Company Brain (20270112120000, 20270114120000, 20270117120000). SYNTHETIC data only.
\set ON_ERROR_STOP on
\o /dev/null
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-00000000bb01', 'admin@example.test', now()),
  ('00000000-0000-0000-0000-00000000bb02', 'lead@example.test', now()),
  ('00000000-0000-0000-0000-00000000bb03', 'manager@example.test', now()),
  ('00000000-0000-0000-0000-00000000bb04', 'gone@example.test', now()),
  ('00000000-0000-0000-0000-00000000bb05', 'salon@example.test', now());
insert into app.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-00000000bb01', 'hub_admin'),
  ('00000000-0000-0000-0000-00000000bb02', 'meeting_leadership'),
  ('00000000-0000-0000-0000-00000000bb03', 'meeting_stc_dm'),
  ('00000000-0000-0000-0000-00000000bb05', 'salon_viewer');
-- The account's name differs from the member list in case: the list's spelling must come back.
insert into app.person_names (user_id, name) values
  ('00000000-0000-0000-0000-00000000bb03', 'tess manager'),
  ('00000000-0000-0000-0000-00000000bb04', 'Gone Person');
insert into l10.meeting_members (meeting_key, name) values ('stc-dm', 'Tess Manager'), ('bcs-dm', 'Tess Manager'), ('stc-dm', 'Gone Person');
insert into l10.attendee_removals (meeting_key, name) values ('bcs-dm', 'Tess Manager');

create function pg_temp.as_user(uid text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, false); end $$;
create function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'FAILED: %', what; end if; end $$;
create function pg_temp.fails(q text, code text, what text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then
    if sqlstate = code then return; end if;
    raise exception 'FAILED: % (got % %)', what, sqlstate, sqlerrm;
  end;
  raise exception 'FAILED: % (allowed)', what;
end $$;
create function pg_temp.person(uid text) returns jsonb language sql as $$
  select p from jsonb_array_elements(public.hub_brain_people()) p where p ->> 'user_id' = uid $$;

set role authenticated;
-- A manager and a salon viewer: nothing, by function or by table.
select pg_temp.as_user(u) || pg_temp.fails('select public.hub_brain_people()', '42501', 'people list refused')::text
  || pg_temp.fails($q$select public.hub_brain_link_add('00000000-0000-0000-0000-00000000bb03', 'Tess Manager', 'k-x')$q$, '42501', 'add refused')::text
  from unnest(array['00000000-0000-0000-0000-00000000bb03', '00000000-0000-0000-0000-00000000bb05']) u;

-- A Hub admin reads everyone and adds a link.
select pg_temp.as_user('00000000-0000-0000-0000-00000000bb01');
select pg_temp.check(jsonb_array_length(public.hub_brain_people()) = 5, 'everyone with an account');
select pg_temp.check(pg_temp.person('00000000-0000-0000-0000-00000000bb03') -> 'rooms' = '[{"key":"stc-dm","name":"STC DM L10","member":"Tess Manager"}]',
  'rooms carry the member list spelling, without the room they were taken off');
select pg_temp.check((pg_temp.person('00000000-0000-0000-0000-00000000bb03') ->> 'disabled')::boolean = false, 'active person');
select pg_temp.check((pg_temp.person('00000000-0000-0000-0000-00000000bb04') ->> 'disabled')::boolean, 'no active role is disabled');
select pg_temp.check(pg_temp.person('00000000-0000-0000-0000-00000000bb03') -> 'link' = 'null', 'no link yet');
select public.hub_brain_link_add('00000000-0000-0000-0000-00000000bb03', 'Tess Manager', 'k-1');
select pg_temp.check(pg_temp.person('00000000-0000-0000-0000-00000000bb03') -> 'link' ->> 'status' = 'active', 'link active');
select pg_temp.check((select created_by = auth.uid() from app.brain_links where brain_key_id = 'k-1'), 'who created it');
select pg_temp.fails($q$select public.hub_brain_link_add('00000000-0000-0000-0000-00000000bb03', 'Tess Manager', 'k-2')$q$, '23505', 'one active link each');
select pg_temp.fails($q$insert into app.brain_links (user_id, person_name, brain_key_id, created_by) values (null, 'x', 'k-9', null)$q$, '42501', 'created_by cannot be written');
select pg_temp.fails('delete from app.brain_links', '42501', 'no deletes');

-- An archived L10 is on nobody's list, though its member list is kept.
reset role;
insert into l10.meeting_archive (meeting_key) values ('stc-dm');
set role authenticated;
select pg_temp.check(pg_temp.person('00000000-0000-0000-0000-00000000bb03') -> 'rooms' = '[]', 'archived rooms are left out');
reset role;
delete from l10.meeting_archive where meeting_key = 'stc-dm';
set role authenticated;

-- The company: set, changed by someone else, and only the three known values.
select public.hub_brain_company_set('00000000-0000-0000-0000-00000000bb03', 'stc');
select pg_temp.fails($q$select public.hub_brain_company_set('00000000-0000-0000-0000-00000000bb03', 'crunch')$q$, '23514', 'unknown company');
select pg_temp.as_user('00000000-0000-0000-0000-00000000bb02');
select public.hub_brain_company_set('00000000-0000-0000-0000-00000000bb03', 'both');
select pg_temp.check(public.hub_brain_companies() = '{"00000000-0000-0000-0000-00000000bb03": "both"}', 'company changed');
select pg_temp.check((select set_by = auth.uid() from app.brain_companies), 'who changed it');

-- The manager cannot see or set companies, even their own.
select pg_temp.as_user('00000000-0000-0000-0000-00000000bb03');
select pg_temp.check(public.hub_brain_companies() = '{}', 'RLS hides companies');
select pg_temp.fails($q$select public.hub_brain_company_set('00000000-0000-0000-0000-00000000bb03', 'stc')$q$, '42501', 'company refused');

-- The manager cannot see or revoke it.
select pg_temp.as_user('00000000-0000-0000-0000-00000000bb03');
select pg_temp.check((select count(*) from app.brain_links) = 0, 'RLS hides links');
select pg_temp.check(not public.hub_brain_link_revoked('k-1'), 'RLS blocks revoke');

-- Leadership can; then a new link may be made and the newest active one is shown.
select pg_temp.as_user('00000000-0000-0000-0000-00000000bb02');
select pg_temp.check(public.hub_brain_link_revoked('k-1'), 'leadership revokes');
select pg_temp.check(pg_temp.person('00000000-0000-0000-0000-00000000bb03') -> 'link' ->> 'status' = 'revoked', 'link revoked');
select public.hub_brain_link_add('00000000-0000-0000-0000-00000000bb03', 'Tess Manager', 'k-3');
select pg_temp.check(pg_temp.person('00000000-0000-0000-0000-00000000bb03') -> 'link' ->> 'key_id' = 'k-3', 'new link shown');

-- Signed out: no access.
reset role;
set role anon;
select pg_temp.fails('select public.hub_brain_people()', '42501', 'anon refused');
select pg_temp.fails('select public.hub_brain_companies()', '42501', 'anon companies refused');
reset role;

-- A deleted account keeps its live link on the page.
delete from auth.users where id = '00000000-0000-0000-0000-00000000bb03';
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000bb01');
select pg_temp.check(exists (select 1 from jsonb_array_elements(public.hub_brain_people()) p
  where p ->> 'user_id' is null and p ->> 'name' = 'Tess Manager' and p -> 'link' ->> 'key_id' = 'k-3' and (p ->> 'disabled')::boolean), 'deleted account link listed');
reset role;

-- New people from the Woven sync: only current, Woven-linked store leaders who have no Hub account.
set role service_role;
select pg_temp.check((public.hub_woven_status_receive('ask_sunny', '[
  {"email":"New@example.test","display_name":"Nia New","status":"invited","woven_linked":true,"role":"salon_director"},
  {"email":"left@example.test","display_name":"Lee Left","status":"disabled","woven_linked":true,"role":"salon_director"},
  {"email":"qa@example.test","display_name":"QA Test One","status":"active","woven_linked":false,"role":"salon_director"},
  {"email":"boss@example.test","display_name":"Bo Boss","status":"active","woven_linked":true,"role":"admin"},
  {"email":"nick@example.test","display_name":"Nick","status":"active","woven_linked":true,"role":"salon_director"},
  {"email":"salon@example.test","display_name":"Has Account","status":"active","woven_linked":true,"role":"salon_director"}]') ->> 'ok')::boolean, 'snapshot received');
reset role;
create function pg_temp.new_people() returns jsonb language sql as $$
  select coalesce(jsonb_agg(p), '[]') from jsonb_array_elements(public.hub_brain_people()) p where p ->> 'woven_id' is not null $$;
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000bb05');
select pg_temp.fails($q$select public.hub_brain_link_add_woven(md5('new@example.test'), 'Nia New', 'w-0')$q$, '42501', 'add for a new person refused');
select pg_temp.fails('select * from app.brain_woven_people()', '42501', 'the list with emails is closed');
select pg_temp.as_user('00000000-0000-0000-0000-00000000bb01');
select pg_temp.check(jsonb_array_length(pg_temp.new_people()) = 1, 'only Nia');
select pg_temp.check(pg_temp.new_people() -> 0 @> '{"name":"Nia New","app_role":"salon_director","company":"stc","disabled":false,"link":null}', 'Nia as sent');
select pg_temp.check(public.hub_brain_people()::text not like '%new@example.test%', 'no email on the page');
select public.hub_brain_link_add_woven(md5('new@example.test'), 'Nia New', 'w-1');
select pg_temp.check(pg_temp.new_people() -> 0 -> 'link' ->> 'key_id' = 'w-1', 'their link shows');
select pg_temp.fails($q$select public.hub_brain_link_add_woven(md5('new@example.test'), 'Nia New', 'w-2')$q$, '23505', 'one active link for a new person');
select pg_temp.fails($q$select public.hub_brain_link_add_woven(md5('left@example.test'), 'Lee Left', 'w-3')$q$, 'P0002', 'nobody who left');
reset role;
-- They get a Hub account: one row, with the link they already had.
insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-00000000bb06', 'new@example.test', now());
set role authenticated;
select pg_temp.check(pg_temp.new_people() = '[]' and pg_temp.person('00000000-0000-0000-0000-00000000bb06') -> 'link' ->> 'key_id' = 'w-1', 'the link follows them');
select pg_temp.check((select count(*) from jsonb_array_elements(public.hub_brain_people()) p where p -> 'link' ->> 'key_id' = 'w-1') = 1, 'listed once');
reset role;
-- Without an account, once they leave: still listed, as gone, until the live link is revoked.
delete from auth.users where id = '00000000-0000-0000-0000-00000000bb06';
update l10.woven_account_status set app_status = 'disabled' where email = 'new@example.test';
set role authenticated;
select pg_temp.check(pg_temp.new_people() = '[]' and exists (select 1 from jsonb_array_elements(public.hub_brain_people()) p
  where p -> 'link' ->> 'key_id' = 'w-1' and (p ->> 'disabled')::boolean), 'live link of someone who left');
reset role;
