-- Partner notes (20261201120000_l10_partner_send_note). SYNTHETIC data only. Run after local_supabase_stub.sql and
-- every L10 migration (supabase/tests/run_l10_partner_tests.sh). Every check raises on failure.
\set ON_ERROR_STOP on
\o /dev/null

-- n1 sends (STC DM and BCS DM); n2 receives (STC DM and BCS DM); lo is Leadership only; lead is Leadership and STC DM;
-- off is STC DM with notes switched off.
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000e1', 'n1@example.test', now()),
  ('00000000-0000-0000-0000-0000000000e2', 'n2@example.test', now()),
  ('00000000-0000-0000-0000-0000000000e3', 'lo@example.test', now()),
  ('00000000-0000-0000-0000-0000000000e4', 'lead@example.test', now()),
  ('00000000-0000-0000-0000-0000000000e5', 'off@example.test', now());
insert into app.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000e1', 'meeting_stc_dm'),
  ('00000000-0000-0000-0000-0000000000e1', 'meeting_bcs_dm'),
  ('00000000-0000-0000-0000-0000000000e2', 'meeting_stc_dm'),
  ('00000000-0000-0000-0000-0000000000e2', 'meeting_bcs_dm'),
  ('00000000-0000-0000-0000-0000000000e3', 'meeting_leadership'),
  ('00000000-0000-0000-0000-0000000000e4', 'meeting_leadership'),
  ('00000000-0000-0000-0000-0000000000e4', 'meeting_stc_dm'),
  ('00000000-0000-0000-0000-0000000000e5', 'meeting_stc_dm');
insert into app.person_names (user_id, name) values
  ('00000000-0000-0000-0000-0000000000e1', 'Nell Sender'),
  ('00000000-0000-0000-0000-0000000000e2', 'Noor Reader');
insert into app.notification_prefs (user_id, kind, enabled) values ('00000000-0000-0000-0000-0000000000e5', 'message', false);

create function pg_temp.as_user(uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, false);
end $$;
create function pg_temp.expect_error(stmt text, code text) returns void language plpgsql as $$
begin
  execute stmt;
  raise exception 'expected error % but the statement succeeded: %', code, stmt;
exception when others then
  if sqlstate <> code then raise exception 'expected % but got % (%): %', code, sqlstate, sqlerrm, stmt; end if;
end $$;
grant execute on function pg_temp.expect_error(text, text) to authenticated, service_role;
-- "recipient-suffix:status" for one partner send, sorted.
create function pg_temp.psend(partner text, email text, meeting text, ids uuid[], body text, ref text) returns text language sql as $$
  select string_agg(right(recipient::text, 2) || ':' || status, ',' order by recipient)
  from public.l10_partner_send_note(partner, email, meeting, ids, body, ref) $$;
grant execute on function pg_temp.psend(text, text, text, uuid[], text, text) to service_role;

\set N2 '00000000-0000-0000-0000-0000000000e2'

-- 1. Only service_role may call the partner function; nobody may call the internal body.
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select pg_temp.expect_error($q$select * from public.l10_partner_send_note('ask-sunny', 'n1@example.test', 'stc-dm', array['00000000-0000-0000-0000-0000000000e2']::uuid[], 'hi', 'r1')$q$, '42501');
select pg_temp.expect_error($q$select * from l10._send_note_as('00000000-0000-0000-0000-0000000000e1', 'stc-dm', array['00000000-0000-0000-0000-0000000000e2']::uuid[], 'hi', 'r1')$q$, '42501');
reset role;
set role service_role;
select pg_temp.expect_error($q$select * from l10._send_note_as('00000000-0000-0000-0000-0000000000e1', 'stc-dm', array['00000000-0000-0000-0000-0000000000e2']::uuid[], 'hi', 'r1')$q$, '42501');

-- 2. Ask Sunny sends to an STC DM member: one bell note, from the sender's Hub account, exactly the Hub's row.
do $$
declare s text;
begin
  s := pg_temp.psend('ask-sunny', ' N1@Example.TEST ', 'stc-dm', array['00000000-0000-0000-0000-0000000000e2']::uuid[], 'Please send the <b>staffing</b> plan by Friday', 'tool-1');
  if s <> 'e2:sent' then raise exception 'expected e2:sent, got %', s; end if;
  -- Send twice (the same draft): sent once.
  s := pg_temp.psend('ask-sunny', 'n1@example.test', 'stc-dm', array['00000000-0000-0000-0000-0000000000e2']::uuid[], 'Please send the staffing plan by Friday', 'tool-1');
  if s <> 'e2:already_sent' then raise exception 'a repeated Send sent again: %', s; end if;
  -- Not a member of the meeting, notes switched off, and yourself: the Hub's statuses.
  s := pg_temp.psend('ask-sunny', 'n1@example.test', 'stc-dm',
    array['00000000-0000-0000-0000-0000000000e3', '00000000-0000-0000-0000-0000000000e5', '00000000-0000-0000-0000-0000000000e1']::uuid[], 'hello', 'tool-2');
  if s <> 'e1:self,e3:not_in_meeting,e5:muted' then raise exception 'statuses differ from the Hub: %', s; end if;
end $$;
reset role;
do $$ begin
  if (select count(*) from app.notifications where kind = 'message') <> 1 then raise exception 'expected exactly one note'; end if;
  if (select excerpt from app.notifications where kind = 'message') <> 'Please send the bstaffing/b plan by Friday' then
    raise exception 'excerpt not cleaned like the Hub: %', (select excerpt from app.notifications where kind = 'message');
  end if;
  if (select actor_id::text || '|' || actor_name || '|' || meeting_key || '|' || item_id from app.notifications where kind = 'message')
     <> '00000000-0000-0000-0000-0000000000e1|Nell Sender|stc-dm|note:00000000-0000-0000-0000-0000000000e1:tool-1' then
    raise exception 'note not attributed to the sender''s Hub account: %', (select actor_id::text || '|' || actor_name || '|' || item_id from app.notifications where kind = 'message');
  end if;
end $$;

-- 3. Refusals: off the allowlist (Leadership), another partner, an unknown or not-a-member sender, bad input.
set role service_role;
select pg_temp.expect_error($q$select * from public.l10_partner_send_note('ask-sunny', 'lead@example.test', 'leadership', array['00000000-0000-0000-0000-0000000000e3']::uuid[], 'hi', 'r3')$q$, '42501');
select pg_temp.expect_error($q$select * from public.l10_partner_send_note('ask-bubbles', 'n1@example.test', 'stc-dm', array['00000000-0000-0000-0000-0000000000e2']::uuid[], 'hi', 'r4')$q$, '42501');
select pg_temp.expect_error($q$select * from public.l10_partner_send_note('ask-sunny', 'nobody@example.test', 'stc-dm', array['00000000-0000-0000-0000-0000000000e2']::uuid[], 'hi', 'r5')$q$, '42501');
select pg_temp.expect_error($q$select * from public.l10_partner_send_note('ask-sunny', 'lo@example.test', 'stc-dm', array['00000000-0000-0000-0000-0000000000e2']::uuid[], 'hi', 'r6')$q$, '42501');
select pg_temp.expect_error($q$select * from public.l10_partner_send_note('ask-sunny', 'n1@example.test', 'stc-dm', array['00000000-0000-0000-0000-0000000000e2']::uuid[], repeat('x', 501), 'r7')$q$, '22023');
select pg_temp.expect_error($q$select * from public.l10_partner_send_note('ask-sunny', 'n1@example.test', 'stc-dm', array['00000000-0000-0000-0000-0000000000e2']::uuid[], '   ', 'r8')$q$, '22023');
select pg_temp.expect_error($q$select * from public.l10_partner_send_note('ask-sunny', 'n1@example.test', 'stc-dm', '{}'::uuid[], 'hi', 'r9')$q$, '22023');
select pg_temp.expect_error($q$select * from public.l10_partner_send_note('ask-sunny', 'n1@example.test', 'stc-dm', array_fill('00000000-0000-0000-0000-0000000000e2'::uuid, array[11]), 'hi', 'r10')$q$, '22023');
select pg_temp.expect_error($q$select * from public.l10_partner_send_note('ask-sunny', 'n1@example.test', 'stc-dm', array['00000000-0000-0000-0000-0000000000e2']::uuid[], 'hi', 'bad ref!')$q$, '22023');
reset role;
do $$ begin
  if (select count(*) from app.notifications where kind = 'message') <> 1 then raise exception 'a refused send wrote a note'; end if;
end $$;

-- 4. Parity: the same note from the Hub (stc-dm) and through the partner path (bcs-dm, allowlisted for this test
--    only) writes the same row apart from the meeting.
insert into l10.partner_meetings (partner_id, meeting_key, note) values ('ask-sunny', 'bcs-dm', 'test only');
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select * from public.send_note('stc-dm', array['00000000-0000-0000-0000-0000000000e2']::uuid[], 'Parity note', 'parity-1');
reset role;
set role service_role;
-- A note's key is the sender and the draft's reference (not the meeting), so the partner path uses its own reference.
select pg_temp.psend('ask-sunny', 'n1@example.test', 'bcs-dm', array['00000000-0000-0000-0000-0000000000e2']::uuid[], 'Parity note', 'parity-2');
reset role;
do $$
declare a text; b text;
begin
  select recipient || '|' || kind || '|' || item_id || '|' || excerpt || '|' || actor_id || '|' || actor_name || '|' || count || '|' || coalesce(read_at::text, '-')
    into a from app.notifications where item_id like '%parity-1' and meeting_key = 'stc-dm';
  select recipient || '|' || kind || '|' || replace(item_id, 'parity-2', 'parity-1') || '|' || excerpt || '|' || actor_id || '|' || actor_name || '|' || count || '|' || coalesce(read_at::text, '-')
    into b from app.notifications where item_id like '%parity-2' and meeting_key = 'bcs-dm';
  if a is null or b is null or a <> b then raise exception 'notes differ: hub % / partner %', a, b; end if;
end $$;
delete from l10.partner_meetings where partner_id = 'ask-sunny' and meeting_key = 'bcs-dm';

-- 5. The hourly limit is the Hub's, shared by both paths: 30 notes an hour per sender.
insert into app.notifications (recipient, kind, meeting_key, item_id, excerpt, actor_id, actor_name)
select '00000000-0000-0000-0000-0000000000e2', 'message', 'stc-dm', 'note:filler:' || g, 'filler', '00000000-0000-0000-0000-0000000000e1', 'Nell Sender'
from generate_series(1, 27) g;
set role service_role;
-- 3 sent so far through either path (tool-1, parity-1, parity-2) + 27 filler = 30: one more is over the limit.
select pg_temp.expect_error($q$select * from public.l10_partner_send_note('ask-sunny', 'n1@example.test', 'stc-dm', array['00000000-0000-0000-0000-0000000000e2']::uuid[], 'one too many', 'r11')$q$, '54000');
reset role;
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select pg_temp.expect_error($q$select * from public.send_note('stc-dm', array['00000000-0000-0000-0000-0000000000e2']::uuid[], 'one too many', 'r12')$q$, '54000');
reset role;

\o
select 'l10 partner note tests passed';
