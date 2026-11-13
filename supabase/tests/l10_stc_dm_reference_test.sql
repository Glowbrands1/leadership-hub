-- The STC DM L10 has no Reference (20261203120000_l10_stc_dm_no_reference). SYNTHETIC data only. Run after
-- local_supabase_stub.sql and every L10 migration (supabase/tests/run_l10_partner_tests.sh). Every check raises on failure.
\set ON_ERROR_STOP on
\o /dev/null

create table if not exists app.profiles (user_id uuid primary key references auth.users (id) on delete cascade, display_name text not null);
-- dm: STC DM only. lead: Leadership and STC DM. adm: hub admin.
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000e1', 'dm@example.test', now()),
  ('00000000-0000-0000-0000-0000000000e2', 'lead@example.test', now()),
  ('00000000-0000-0000-0000-0000000000e3', 'adm@example.test', now());
insert into app.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000e1', 'meeting_stc_dm'),
  ('00000000-0000-0000-0000-0000000000e2', 'meeting_leadership'),
  ('00000000-0000-0000-0000-0000000000e2', 'meeting_stc_dm'),
  ('00000000-0000-0000-0000-0000000000e3', 'hub_admin');
-- Both meetings already carry a Business Plan and seats (as the STC DM document does today).
insert into l10.meeting_state (meeting_key, data, version) values
  ('stc-dm', '{"vto":{"purpose":"STC plan"},"seats":[{"id":"s1","name":"Seat"}],"rocks":[{"id":"r1","title":"Rock"}]}', 3),
  ('leadership', '{"vto":{"purpose":"Company plan"},"seats":[{"id":"s9"}],"rocks":[]}', 5);
insert into l10.meeting_state_history (meeting_key, version, data, saved_at) values
  ('stc-dm', 2, '{"vto":{"purpose":"Old STC plan"},"seats":[],"rocks":[]}', now() - interval '1 day');

create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, false);
$$;
grant execute on function pg_temp.as_user(text) to authenticated;

-- 1. Every STC DM read leaves the Reference out, for everyone (a member, a Leadership member, a hub admin).
set role authenticated;
do $$
declare u text;
begin
  foreach u in array array['00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000e3'] loop
    perform pg_temp.as_user(u);
    if (public.l10_load_meeting('stc-dm') -> 'data') ?| array['vto', 'seats'] then raise exception 'load carries the Reference for %', u; end if;
    if (public.l10_load_meeting('stc-dm') -> 'data' -> 'rocks') is null then raise exception 'load lost the rest of the document'; end if;
    if public.l10_history_get('stc-dm', 2) ?| array['vto', 'seats'] then raise exception 'history_get carries the Reference'; end if;
    if public.l10_history_get('stc-dm', 3) ?| array['vto', 'seats'] then raise exception 'history_get (current) carries the Reference'; end if;
    if exists (select 1 from public.l10_history_range('stc-dm', 1, 3) r where r.data ?| array['vto', 'seats']) then raise exception 'history_range carries the Reference'; end if;
  end loop;
end $$;

-- 2. The Leadership L10 is unchanged: its members and hub admins still read its Business Plan and seats.
do $$ begin
  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000e2');
  if public.l10_load_meeting('leadership') -> 'data' -> 'vto' ->> 'purpose' <> 'Company plan' then raise exception 'leadership plan hidden'; end if;
  if jsonb_array_length(public.l10_load_meeting('leadership') -> 'data' -> 'seats') <> 1 then raise exception 'leadership seats hidden'; end if;
  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000e3');
  if public.l10_load_meeting('leadership') -> 'data' -> 'vto' ->> 'purpose' <> 'Company plan' then raise exception 'admin lost the leadership plan'; end if;
  -- An STC DM-only member still cannot open the Leadership L10 at all.
  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
  if public.l10_load_meeting('leadership') is not null then raise exception 'dm reads leadership'; end if;
end $$;

-- 3. The raw tables no longer hand out documents: the data column is refused, the other columns still read.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
do $$ begin
  begin
    perform data from l10.meeting_state where meeting_key = 'stc-dm';
    raise exception 'data column readable';
  exception when insufficient_privilege then null;
  end;
  begin
    perform data from l10.meeting_state_history where meeting_key = 'stc-dm';
    raise exception 'history data column readable';
  exception when insufficient_privilege then null;
  end;
  if (select version from l10.meeting_state where meeting_key = 'stc-dm') <> 3 then raise exception 'version not readable'; end if;
  if (select count(*) from public.l10_meeting_history('stc-dm')) <> 1 then raise exception 'l10_meeting_history broke'; end if;
end $$;

-- 4. A save from the STC DM page keeps the stored Reference exactly (hidden, never deleted), even if it sends one.
do $$ begin
  perform public.l10_save_meeting('stc-dm', 3, '{"rocks":[{"id":"r1","title":"Rock renamed"}],"vto":{"purpose":"overwritten?"},"seats":[]}');
end $$;
reset role;
do $$ declare d jsonb := (select data from l10.meeting_state where meeting_key = 'stc-dm'); begin
  if d -> 'vto' ->> 'purpose' <> 'STC plan' then raise exception 'stored plan changed: %', d -> 'vto'; end if;
  if jsonb_array_length(d -> 'seats') <> 1 then raise exception 'stored seats changed'; end if;
  if d -> 'rocks' -> 0 ->> 'title' <> 'Rock renamed' then raise exception 'the save itself was lost'; end if;
  if (select data -> 'vto' ->> 'purpose' from l10.meeting_state_history where meeting_key = 'stc-dm' and version = 3) <> 'STC plan' then raise exception 'history lost the plan'; end if;
end $$;

-- 5. The partner path (Ask Sunny) gets the same: no Reference in load, history or a restored version.
insert into l10.partner_meetings (partner_id, meeting_key) values ('ask-sunny', 'stc-dm') on conflict do nothing;
set role service_role;
do $$ begin
  if (public.l10_partner_load_meeting('ask-sunny', 'dm@example.test', 'stc-dm') -> 'data') ?| array['vto', 'seats'] then raise exception 'partner load carries the Reference'; end if;
  if public.l10_partner_history_get('ask-sunny', 'dm@example.test', 'stc-dm', 2) ?| array['vto', 'seats'] then raise exception 'partner history_get carries the Reference'; end if;
  if exists (select 1 from public.l10_partner_history_range('ask-sunny', 'dm@example.test', 'stc-dm', 1, 4) r where r.data ?| array['vto', 'seats']) then raise exception 'partner history_range carries the Reference'; end if;
  -- Restoring version 2 (as Restore does: its document, saved on top) keeps the stored Reference too.
  perform public.l10_partner_save_meeting('ask-sunny', 'dm@example.test', 'stc-dm', 4, public.l10_partner_history_get('ask-sunny', 'dm@example.test', 'stc-dm', 2));
end $$;
reset role;
do $$ begin
  if (select data -> 'vto' ->> 'purpose' from l10.meeting_state where meeting_key = 'stc-dm') <> 'STC plan' then raise exception 'restore dropped the plan'; end if;
end $$;

\o
select 'l10 stc-dm reference tests passed';
