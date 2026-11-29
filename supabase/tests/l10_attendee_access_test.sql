-- Attendee-only meetings (the owner, 27 Nov 2026: "make sure only attendees of that meeting can access that page, if not
-- attendee it will show "you are not an attendee of this meeting""; admins open every meeting: "should admins be able to
-- open every meeting? - yes for all 3 apps"). SYNTHETIC data only. Run after every L10 migration
-- (supabase/tests/run_l10_partner_tests.sh). Every check raises on failure.
\set ON_ERROR_STOP on
\o /dev/null

-- att: STC DM attendee. adm: hub_admin with no meeting role at all (as every live admin is). out: no role.
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000f1', 'aa-att@example.test', now()),
  ('00000000-0000-0000-0000-0000000000f2', 'aa-adm@example.test', now()),
  ('00000000-0000-0000-0000-0000000000f3', 'aa-out@example.test', now());
insert into app.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000f1', 'meeting_stc_dm'),
  ('00000000-0000-0000-0000-0000000000f2', 'hub_admin');

-- A saved document for each meeting, so there is something to withhold.
insert into l10.meeting_state (meeting_key, version, data)
select key, 1, '{"todos": [{"id": "t", "text": "Invented to-do"}]}'::jsonb from l10.meetings
on conflict (meeting_key) do nothing;

create function pg_temp.as_user(id text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', id, 'role', 'authenticated')::text, false) $$;

set role authenticated;

-- 1. An attendee opens their meeting, and only it.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
do $$ begin
  if (select array_agg(key order by key) from public.l10_my_meetings()) <> array['stc-dm'] then raise exception 'attendee list: %', (select array_agg(key) from public.l10_my_meetings()); end if;
  if public.l10_load_meeting('stc-dm') is null then raise exception 'attendee could not open stc-dm'; end if;
end $$;
-- Another meeting's document is withheld: the reader returns nothing (null), never its content.
do $$ begin
  if public.l10_load_meeting('leadership') is not null or public.l10_load_meeting('bcs-dm') is not null then raise exception 'attendee read another meeting'; end if;
end $$;

-- 2. Someone who attends nothing opens nothing.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f3');
do $$ begin
  if exists (select 1 from public.l10_my_meetings()) then raise exception 'non-attendee listed a meeting'; end if;
end $$;
do $$ begin
  if public.l10_load_meeting('stc-dm') is not null then raise exception 'non-attendee read a meeting'; end if;
end $$;

-- 3. An admin who attends none of them opens every one.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f2');
do $$
declare k text;
begin
  if (select count(*) from public.l10_my_meetings()) <> (select count(*) from l10.meetings) then raise exception 'admin should list every meeting'; end if;
  for k in select meeting_key from l10.meeting_state loop
    if public.l10_load_meeting(k) is null then raise exception 'admin could not open %', k; end if;
  end loop;
end $$;
reset role;

\o
select 'l10_attendee_access_test passed';
