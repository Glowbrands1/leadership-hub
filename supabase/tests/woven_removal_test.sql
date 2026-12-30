-- The Woven clean-up acts on leavers only (20270118120000). SYNTHETIC data only.
\set ON_ERROR_STOP on
\o /dev/null
-- Made by 20261031120000_hvac_edit_support.sql, which this run leaves out.
create table if not exists app.profiles (user_id uuid primary key references auth.users (id) on delete cascade, display_name text not null);
create function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'FAILED: %', what; end if; end $$;
create function pg_temp.id(n int) returns uuid language sql as $$ select ('00000000-0000-0000-0000-0000000cc0' || lpad(n::text, 2, '0'))::uuid $$;

insert into auth.users (id, email, email_confirmed_at)
select pg_temp.id(n), 'p' || n || '@example.test', now() from generate_series(1, 6) n;
insert into app.profiles (user_id, display_name) select pg_temp.id(n), 'Person ' || n from generate_series(1, 6) n on conflict do nothing;
insert into app.person_names (user_id, name) select pg_temp.id(n), 'Person ' || n from generate_series(1, 6) n;
insert into app.user_roles (user_id, role) select pg_temp.id(n), 'meeting_stc_dm' from generate_series(1, 6) n;
insert into l10.meeting_members (meeting_key, name) select 'stc-dm', 'Person ' || n from generate_series(1, 6) n;
create function pg_temp.has_hub(n int) returns boolean language sql as $$
  select exists (select 1 from app.user_roles where user_id = pg_temp.id(n))
     and exists (select 1 from l10.meeting_members where meeting_key = 'stc-dm' and name = 'Person ' || n) $$;
create function pg_temp.no_hub(n int) returns boolean language sql as $$
  select not exists (select 1 from app.user_roles where user_id = pg_temp.id(n))
     and not exists (select 1 from l10.meeting_members where meeting_key = 'stc-dm' and name = 'Person ' || n) $$;
-- Sends both lists as the sender does: it says woven_linked for every account that is off, whoever turned it off.
create function pg_temp.send(sunny jsonb, bubbles jsonb) returns jsonb language plpgsql as $$
declare fill jsonb := (select jsonb_agg(jsonb_build_object('email', 'f' || g || '@example.test', 'status', 'active')) from generate_series(1, 5) g);
begin
  perform public.hub_woven_status_receive('ask_bubbles', fill || bubbles);
  return public.hub_woven_status_receive('ask_sunny', fill || sunny);
end $$;
create function pg_temp.acct(n int, status text, woven text) returns jsonb language sql as $$
  select jsonb_build_object('email', 'p' || n || '@example.test', 'display_name', 'Person ' || n, 'status', status, 'woven_linked', true, 'woven_status', woven) $$;

update auth.users set banned_until = now() + interval '10 years' where id = pg_temp.id(5);
-- 1 off by an admin; 2 terminated; 3 terminated in one app, on in the other; 4 off by an admin with no Woven link;
-- 5 Hub login off; 6 on.
create temp table r as select pg_temp.send(
  jsonb_build_array(pg_temp.acct(1, 'disabled', 'linked'), pg_temp.acct(2, 'disabled', 'terminated'), pg_temp.acct(3, 'disabled', 'terminated'),
                    pg_temp.acct(4, 'disabled', null), pg_temp.acct(5, 'disabled', null), pg_temp.acct(6, 'active', 'linked')),
  jsonb_build_array(pg_temp.acct(3, 'active', 'linked'))) as v;
select pg_temp.check((select v #>> '{result,blocked}' is null and v ->> 'ok' = 'true' from r), 'the run is not blocked');
select pg_temp.check(pg_temp.has_hub(1), 'turned off in one Ask app by an admin: keeps the Hub and the L10');
select pg_temp.check(pg_temp.no_hub(2), 'terminated in Woven: loses both');
select pg_temp.check(pg_temp.has_hub(3), 'still has the other Ask app: keeps both');
select pg_temp.check(pg_temp.has_hub(4), 'turned off by an admin, not in Woven: keeps both');
select pg_temp.check(pg_temp.no_hub(5), 'Hub login off: loses both, as before');
select pg_temp.check(pg_temp.has_hub(6), 'active: keeps both');

-- Turned off by an admin in both apps: still only those apps. Then Woven terminates them: now they lose the Hub.
select pg_temp.send(jsonb_build_array(pg_temp.acct(1, 'disabled', 'linked'), pg_temp.acct(2, 'disabled', 'terminated')), jsonb_build_array(pg_temp.acct(1, 'disabled', 'linked')));
select pg_temp.check(pg_temp.has_hub(1), 'off in both Ask apps by an admin: keeps the Hub');
select pg_temp.send(jsonb_build_array(pg_temp.acct(1, 'disabled', 'terminated'), pg_temp.acct(2, 'disabled', 'terminated')), '[]');
select pg_temp.check(pg_temp.no_hub(1), 'terminated later: loses it');
select pg_temp.check(pg_temp.no_hub(2), 'a leaver is not given back by the next run');
-- Back on in Woven and the app: given back, as before.
select pg_temp.send(jsonb_build_array(pg_temp.acct(1, 'active', 'linked'), pg_temp.acct(2, 'disabled', 'terminated')), '[]');
select pg_temp.check(pg_temp.has_hub(1) and pg_temp.no_hub(2), 'turned back on: given back');

-- The guards still hold: nothing happens when a leader is on the list.
insert into app.user_roles (user_id, role) values (pg_temp.id(6), 'hub_admin');
select pg_temp.check((pg_temp.send(jsonb_build_array(pg_temp.acct(6, 'disabled', 'terminated')), '[]') #>> '{result,blocked}') like 'a leader%', 'a Hub admin blocks the run');
select pg_temp.check(pg_temp.has_hub(6), 'and keeps everything');
