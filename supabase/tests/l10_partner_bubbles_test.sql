-- Ask Bubbles partner access tests (20261204120000). SYNTHETIC data only. Run after local_supabase_stub.sql and every
-- L10 migration (supabase/tests/run_l10_partner_tests.sh). Every check raises on failure.
-- Ask Bubbles may open bcs-dm and nothing else; Ask Sunny keeps stc-dm and cannot open bcs-dm.
\set ON_ERROR_STOP on
\o /dev/null

create table if not exists app.profiles (user_id uuid primary key references auth.users (id) on delete cascade, display_name text not null);
revoke all on app.profiles from public, anon, authenticated;

-- b1: BCS DM member. s1: STC DM member. both: BCS DM and STC DM. lo: Leadership only. adm: hub_admin.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000b1', 'b1@example.test'),
  ('00000000-0000-0000-0000-0000000000b2', 's1@example.test'),
  ('00000000-0000-0000-0000-0000000000b3', 'both@example.test'),
  ('00000000-0000-0000-0000-0000000000b4', 'lo@example.test'),
  ('00000000-0000-0000-0000-0000000000b5', 'adm@example.test');
update auth.users set email_confirmed_at = now() - interval '30 days';
insert into app.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000b1', 'meeting_bcs_dm'),
  ('00000000-0000-0000-0000-0000000000b2', 'meeting_stc_dm'),
  ('00000000-0000-0000-0000-0000000000b3', 'meeting_bcs_dm'),
  ('00000000-0000-0000-0000-0000000000b3', 'meeting_stc_dm'),
  ('00000000-0000-0000-0000-0000000000b4', 'meeting_leadership'),
  ('00000000-0000-0000-0000-0000000000b5', 'hub_admin');

create function pg_temp.expect_error(stmt text, code text) returns void language plpgsql as $$
begin
  execute stmt;
  raise exception 'expected error % but the statement succeeded: %', code, stmt;
exception when others then
  if sqlstate <> code then raise exception 'expected error % but got % (%): %', code, sqlstate, sqlerrm, stmt; end if;
end $$;

-- 1. The allowlist: ask-sunny -> stc-dm and the three STC SD L10s; ask-bubbles -> bcs-dm and bcs-gm. Changed on purpose
--    17 Nov 2026 (20261207120000): the GM L10 in Ask Bubbles and the SD L10s in Ask Sunny; still nothing else.
do $$ begin
  if (select array_agg(meeting_key order by meeting_key) from l10.partner_meetings where partner_id = 'ask-bubbles') <> array['bcs-dm', 'bcs-gm'] then
    raise exception 'ask-bubbles allowlist is not exactly bcs-dm and bcs-gm';
  end if;
  if (select array_agg(meeting_key order by meeting_key) from l10.partner_meetings where partner_id = 'ask-sunny') <> array['stc-dm', 'stc-sd-one', 'stc-sd-three', 'stc-sd-two'] then
    raise exception 'ask-sunny allowlist widened';
  end if;
end $$;

set role service_role;

-- 2. Ask Bubbles opens bcs-dm for a BCS DM member (save, then load, history), with email matched case-insensitively.
do $$
declare r jsonb;
begin
  r := public.l10_partner_save_meeting('ask-bubbles', 'B1@Example.test', 'bcs-dm', 0, '{"todos":[]}');
  if (r ->> 'version')::int <> 1 then raise exception 'ask-bubbles save on bcs-dm failed: %', r; end if;
  if (public.l10_partner_load_meeting('ask-bubbles', 'b1@example.test', 'bcs-dm') ->> 'version')::int <> 1 then raise exception 'ask-bubbles cannot load bcs-dm'; end if;
  if not (public.l10_partner_whoami('ask-bubbles', 'b1@example.test') -> 'meetings') @> '[{"key":"bcs-dm"}]' then raise exception 'whoami misses bcs-dm'; end if;
  if jsonb_array_length(public.l10_partner_whoami('ask-bubbles', 'both@example.test') -> 'meetings') <> 1 then raise exception 'ask-bubbles shows more than bcs-dm'; end if;
  if (select count(*) from public.l10_partner_history_list('ask-bubbles', 'b1@example.test', 'bcs-dm')) <> 1 then raise exception 'ask-bubbles history wrong'; end if;
end $$;

-- 3. Ask Bubbles never opens stc-dm or leadership, even for someone who holds those roles (or hub_admin).
select pg_temp.expect_error($q$select public.l10_partner_load_meeting('ask-bubbles', 'both@example.test', 'stc-dm')$q$, '42501');
select pg_temp.expect_error($q$select public.l10_partner_save_meeting('ask-bubbles', 'both@example.test', 'stc-dm', 0, '{}')$q$, '42501');
select pg_temp.expect_error($q$select public.l10_partner_load_meeting('ask-bubbles', 'lo@example.test', 'leadership')$q$, '42501');
select pg_temp.expect_error($q$select public.l10_partner_load_meeting('ask-bubbles', 'adm@example.test', 'leadership')$q$, '42501');
select pg_temp.expect_error($q$select public.l10_partner_load_meeting('ask-bubbles', 'adm@example.test', 'stc-dm')$q$, '42501');

-- 4. Ask Bubbles needs the person's bcs-dm role: an STC DM-only or Leadership-only person is refused.
select pg_temp.expect_error($q$select public.l10_partner_load_meeting('ask-bubbles', 's1@example.test', 'bcs-dm')$q$, '42501');
select pg_temp.expect_error($q$select public.l10_partner_load_meeting('ask-bubbles', 'lo@example.test', 'bcs-dm')$q$, '42501');
do $$ begin
  if jsonb_array_length(public.l10_partner_whoami('ask-bubbles', 's1@example.test') -> 'meetings') <> 0 then raise exception 'stc-only person sees a bubbles meeting'; end if;
end $$;

-- 5. Ask Sunny cannot open bcs-dm, even for a BCS DM member; it still opens stc-dm.
select pg_temp.expect_error($q$select public.l10_partner_load_meeting('ask-sunny', 'b1@example.test', 'bcs-dm')$q$, '42501');
select pg_temp.expect_error($q$select public.l10_partner_save_meeting('ask-sunny', 'both@example.test', 'bcs-dm', 1, '{}')$q$, '42501');
do $$ begin
  if (public.l10_partner_whoami('ask-sunny', 'both@example.test') -> 'meetings') @> '[{"key":"bcs-dm"}]' then raise exception 'ask-sunny sees bcs-dm'; end if;
  if not (public.l10_partner_whoami('ask-sunny', 'both@example.test') -> 'meetings') @> '[{"key":"stc-dm"}]' then raise exception 'ask-sunny lost stc-dm'; end if;
end $$;

-- 6. bcs-dm has no Reference (owner's decision, 15 Nov 2026), like stc-dm: a save cannot write the plan or seats, a
--    load never returns them, and a plan stored before is kept, not deleted.
reset role;
update l10.meeting_state set data = data || '{"vto":{"stored":true},"seats":[{"s":1}]}' where meeting_key = 'bcs-dm';
set role service_role;
do $$
declare d jsonb;
begin
  perform public.l10_partner_save_meeting('ask-bubbles', 'b1@example.test', 'bcs-dm', 1, '{"todos":[],"vto":{"x":1},"seats":[]}');
  d := public.l10_partner_load_meeting('ask-bubbles', 'b1@example.test', 'bcs-dm') -> 'data';
  if d ? 'vto' or d ? 'seats' then raise exception 'bcs-dm Reference is visible'; end if;
  if (public.l10_partner_load_meeting('ask-bubbles', 'b1@example.test', 'bcs-dm') ->> 'version')::int <> 2 then raise exception 'bcs-dm save did not land'; end if;
end $$;
reset role;
do $$ begin
  if (select data -> 'vto' from l10.meeting_state where meeting_key = 'bcs-dm') <> '{"stored":true}'::jsonb then raise exception 'stored bcs-dm plan was changed'; end if;
  -- bcs-gm lost its Reference on 17 Nov 2026 (20261207120000); leadership keeps it.
  if not l10.reference_hidden('bcs-dm') or not l10.reference_hidden('stc-dm') or l10.reference_hidden('leadership') or not l10.reference_hidden('bcs-gm') then raise exception 'reference_hidden keys wrong'; end if;
end $$;
set role service_role;

reset role;

\o
select 'l10 partner bubbles tests passed';
