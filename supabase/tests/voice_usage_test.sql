-- Voice usage tests (20261214120000, day zone 20261221120000). SYNTHETIC data only. Run after local_supabase_stub.sql, 20261022120000_hub_access
-- 20261214120000_voice_usage and 20261221120000_voice_usage_central_day (supabase/tests/run_voice_usage_tests.sh). Every check raises on failure.
\set ON_ERROR_STOP on
\o /dev/null

-- a..g: active roles. n: no role. x: an expired role. All invented.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000e0a1', 'ava.sample@example.test'),
  ('00000000-0000-0000-0000-00000000e0b2', 'ben.sample@example.test'),
  ('00000000-0000-0000-0000-00000000e0c3', 'cal.sample@example.test'),
  ('00000000-0000-0000-0000-00000000e0d4', 'dee.sample@example.test'),
  ('00000000-0000-0000-0000-00000000e0e5', 'eli.sample@example.test'),
  ('00000000-0000-0000-0000-00000000e0f6', 'fay.sample@example.test'),
  ('00000000-0000-0000-0000-00000000e0a7', 'gus.sample@example.test'),
  ('00000000-0000-0000-0000-00000000e0b8', 'nia.sample@example.test'),
  ('00000000-0000-0000-0000-00000000e0d1', 'hal.sample@example.test'),
  ('00000000-0000-0000-0000-00000000e0d2', 'ivy.sample@example.test'),
  ('00000000-0000-0000-0000-00000000e0c9', 'xan.sample@example.test');
insert into app.user_roles (user_id, role, expires_at)
select id, 'salon_viewer', null from auth.users where email in
  ('ava.sample@example.test', 'ben.sample@example.test', 'cal.sample@example.test', 'dee.sample@example.test',
   'eli.sample@example.test', 'fay.sample@example.test', 'gus.sample@example.test', 'hal.sample@example.test', 'ivy.sample@example.test');
insert into app.user_roles (user_id, role, expires_at) values ('00000000-0000-0000-0000-00000000e0c9', 'salon_viewer', now() - interval '1 day');

create function pg_temp.expect_error(stmt text, code text) returns void language plpgsql as $$
begin
  execute stmt;
  raise exception 'expected error % but the statement succeeded: %', code, stmt;
exception when others then
  if sqlstate <> code then raise exception 'expected error % but got % (%): %', code, sqlstate, sqlerrm, stmt; end if;
end $$;
create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, false)
$$;
-- Rows placed in the past as the database owner (the app itself can never do this).
create function pg_temp.seed(uid uuid, at timestamptz, n integer, secs numeric, st text default 'succeeded') returns void language sql as $$
  insert into app.voice_usage (user_id, created_at, status, clip_seconds, billed_seconds, finished_at)
  select uid, at, st, least(greatest(secs, 0.5), 60), secs, case when st = 'pending' then null else at end from generate_series(1, n)
$$;
grant execute on function pg_temp.expect_error(text, text), pg_temp.as_user(text) to authenticated;

-- 0. The Central day (America/Chicago; the owner, 27 Nov 2026: "central"), at fixed instants so it never depends on
--    when the test runs. CST midnight is 06:00 UTC, CDT midnight 05:00 UTC; 8 Mar 2026 is 23 hours, 1 Nov 2026 is 25.
do $$
declare
  c record;
begin
  for c in select * from (values
    ('2026-11-27 05:59:59+00'::timestamptz, '2026-11-26 06:00:00+00'::timestamptz, '2026-11-27 06:00:00+00'::timestamptz), -- 23:59:59 CST
    ('2026-11-27 06:00:00+00', '2026-11-27 06:00:00+00', '2026-11-28 06:00:00+00'),                                         -- 00:00:00 CST
    ('2026-11-27 16:00:00+00', '2026-11-27 06:00:00+00', '2026-11-28 06:00:00+00'),                                         -- Manila's midnight: same day
    ('2026-07-16 04:59:59+00', '2026-07-15 05:00:00+00', '2026-07-16 05:00:00+00'),                                         -- 23:59:59 CDT
    ('2026-07-16 05:00:00+00', '2026-07-16 05:00:00+00', '2026-07-17 05:00:00+00'),                                         -- 00:00:00 CDT
    ('2026-03-08 08:00:00+00', '2026-03-08 06:00:00+00', '2026-03-09 05:00:00+00'),                                         -- spring: 23 h day
    ('2026-03-09 04:59:59+00', '2026-03-08 06:00:00+00', '2026-03-09 05:00:00+00'),
    ('2026-11-01 07:30:00+00', '2026-11-01 05:00:00+00', '2026-11-02 06:00:00+00'),                                         -- autumn: 25 h day, the repeated 01:30
    ('2026-11-02 05:59:59+00', '2026-11-01 05:00:00+00', '2026-11-02 06:00:00+00')
  ) as t(at, day_start, next_start) loop
    if app.voice_day_start(c.at) <> c.day_start then raise exception 'day start wrong at %: % (expected %)', c.at, app.voice_day_start(c.at), c.day_start; end if;
    if app.voice_next_day_start(c.at) <> c.next_start then raise exception 'next day wrong at %: % (expected %)', c.at, app.voice_next_day_start(c.at), c.next_start; end if;
  end loop;
  if exists (select 1 from pg_proc where proname = 'voice_manila_day_start') then raise exception 'the Manila day function is still there'; end if;
end $$;

set role authenticated;

-- 1. Signed out, no role and an expired role are refused. The table is closed to everyone in the app.
select set_config('request.jwt.claims', '', false);
select pg_temp.expect_error($$ select public.voice_usage_start(5) $$, '28000');
select pg_temp.expect_error($$ select public.voice_usage_finish(gen_random_uuid(), 'succeeded', 5, 200, null, 100) $$, '28000');
select pg_temp.as_user('00000000-0000-0000-0000-00000000e0b8');
select pg_temp.expect_error($$ select public.voice_usage_start(5) $$, '42501');
select pg_temp.as_user('00000000-0000-0000-0000-00000000e0c9');
select pg_temp.expect_error($$ select public.voice_usage_start(5) $$, '42501');

-- 2. Per minute: ava's 11th request inside 60 seconds is refused, with a wait of at most 60 seconds.
select pg_temp.as_user('00000000-0000-0000-0000-00000000e0a1');
do $$
declare r jsonb;
begin
  for i in 1..10 loop
    r := public.voice_usage_start(2);
    if not (r ->> 'ok')::boolean then raise exception 'request % refused: %', i, r; end if;
  end loop;
  r := public.voice_usage_start(2);
  if (r ->> 'ok')::boolean or r ->> 'reason' <> 'minute' then raise exception '11th not refused per minute: %', r; end if;
  if (r ->> 'retry_after_seconds')::int not between 1 and 60 then raise exception 'minute wait wrong: %', r; end if;
end $$;
select pg_temp.expect_error($$ select * from app.voice_usage $$, '42501');
select pg_temp.expect_error($$ update app.voice_usage set status = 'failed' $$, '42501');
select pg_temp.expect_error($$ delete from app.voice_usage $$, '42501');
select pg_temp.expect_error($$ insert into app.voice_usage (user_id, clip_seconds, billed_seconds) values (gen_random_uuid(), 1, 1) $$, '42501');

-- 3. Finishing: only the caller's own pending rows. ben cannot finish (or see) ava's.
reset role;
create temp table ava_row as select id from app.voice_usage where user_id = '00000000-0000-0000-0000-00000000e0a1' order by created_at limit 1;
grant select on ava_row to authenticated;
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000e0b2');
do $$ begin
  if public.voice_usage_finish((select id from ava_row), 'failed', null, 500, 'inference_error', 10) then raise exception 'ben finished ava''s row'; end if;
end $$;
select pg_temp.expect_error($$ select * from app.voice_usage where id = (select id from ava_row) $$, '42501');
select pg_temp.as_user('00000000-0000-0000-0000-00000000e0a1');
select pg_temp.expect_error($$ select public.voice_usage_finish((select id from ava_row), 'pending', null, 200, null, 10) $$, '22023');
do $$ begin
  if not public.voice_usage_finish((select id from ava_row), 'succeeded', 3.5, 200, null, 812) then raise exception 'ava could not finish her row'; end if;
  if public.voice_usage_finish((select id from ava_row), 'failed', null, 500, null, 10) then raise exception 'a finished row was finished again'; end if;
  if public.voice_usage_finish(gen_random_uuid(), 'succeeded', 1, 200, null, 1) then raise exception 'unknown id finished'; end if;
end $$;
reset role;
do $$
declare r record;
begin
  select * into r from app.voice_usage where id = (select id from ava_row);
  if r.status <> 'succeeded' or r.audio_seconds <> 3.5 or r.billed_seconds <> 3.5 or r.http_status <> 200 or r.latency_ms <> 812 then
    raise exception 'finish stored the wrong values: %', row_to_json(r);
  end if;
end $$;

-- 4. Two overlapping requests: ben has 9 this minute; the first new one is pending (not finished) and still counts,
--    so the second is refused. (run_voice_usage_tests.sh also races two real sessions against each other.)
select pg_temp.seed('00000000-0000-0000-0000-00000000e0b2', now() - interval '20 seconds', 9, 2);
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000e0b2');
do $$
declare r1 jsonb := public.voice_usage_start(4); r2 jsonb := public.voice_usage_start(4);
begin
  if not (r1 ->> 'ok')::boolean then raise exception 'first overlapping request refused: %', r1; end if;
  if (r2 ->> 'ok')::boolean or r2 ->> 'reason' <> 'minute' then raise exception 'second overlapping request not refused: %', r2; end if;
end $$;
reset role;

-- 5. Per day: cal has 120 requests earlier today; the next is refused until Central midnight, with a wait to then.
select pg_temp.seed('00000000-0000-0000-0000-00000000e0c3', greatest(app.voice_day_start(now()), now() - interval '5 minutes'), 120, 1);
-- The next Central midnight, worked out here as the owner: the app's role cannot call app.voice_next_day_start.
create temp table next_central_midnight as select app.voice_next_day_start(clock_timestamp()) as at;
grant select on next_central_midnight to authenticated;
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000e0c3');
do $$
declare r jsonb := public.voice_usage_start(1);
begin
  if (r ->> 'ok')::boolean or r ->> 'reason' <> 'day' then raise exception '121st of the day not refused: %', r; end if;
  if abs((r ->> 'retry_after_seconds')::int - extract(epoch from ((select at from next_central_midnight) - clock_timestamp()))) > 2 then
    raise exception 'day wait is not the time to Central midnight: %', r;
  end if;
end $$;
reset role;

-- 6. Audio seconds per day, and clamping: dee has 1790 s today. A 9 s clip fits (1799); then a 0.1 s clip counts as 0.5
--    and fits (1799.5); then a 1 s clip does not. A clip reported as 500 s counts as 60.
select pg_temp.seed('00000000-0000-0000-0000-00000000e0d4', greatest(app.voice_day_start(now()), now() - interval '5 minutes'), 1, 1790);
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000e0d4');
do $$
declare r jsonb;
begin
  r := public.voice_usage_start(9);
  if not (r ->> 'ok')::boolean then raise exception '9 s at 1790 refused: %', r; end if;
  r := public.voice_usage_start(0.1);
  if not (r ->> 'ok')::boolean then raise exception '0.1 s at 1799 refused: %', r; end if;
  r := public.voice_usage_start(1);
  if (r ->> 'ok')::boolean or r ->> 'reason' <> 'day' then raise exception 'audio cap not reached: %', r; end if;
end $$;
reset role;
do $$ begin
  if (select array_agg(clip_seconds order by created_at) from app.voice_usage where user_id = '00000000-0000-0000-0000-00000000e0d4' and status = 'pending')
     <> array[9, 0.5]::numeric[] then raise exception 'pending clips not clamped'; end if;
end $$;
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000e0a7');
do $$
declare r jsonb := public.voice_usage_start(500);
begin
  if not (r ->> 'ok')::boolean then raise exception 'long clip refused: %', r; end if;
end $$;
reset role;
do $$ begin
  if (select clip_seconds from app.voice_usage where user_id = '00000000-0000-0000-0000-00000000e0a7') <> 60 then raise exception '500 s not clamped to 60'; end if;
end $$;

-- 7. Failed requests and the audio caps: dee has 1790 s plus two pending clips (9 s and 0.5 s). A clear provider
--    rejection (415) frees the 9 s; a timeout (status 0) keeps the 0.5 s. So 9 s fits again (1799.5) and 1 s does not.
reset role;
create temp table dee_rows as
  select id, clip_seconds from app.voice_usage where user_id = '00000000-0000-0000-0000-00000000e0d4' and status = 'pending';
grant select on dee_rows to authenticated;
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000e0d4');
do $$
declare r jsonb;
begin
  if not public.voice_usage_finish((select id from dee_rows where clip_seconds = 9), 'failed', null, 415, 'unsupported_media_type', 40) then raise exception 'could not finish the 415'; end if;
  if not public.voice_usage_finish((select id from dee_rows where clip_seconds = 0.5), 'failed', null, 0, 'timeout', 28000) then raise exception 'could not finish the timeout'; end if;
  r := public.voice_usage_start(9);
  if not (r ->> 'ok')::boolean then raise exception 'a 415 failure still counted its seconds: %', r; end if;
  r := public.voice_usage_start(1);
  if (r ->> 'ok')::boolean or r ->> 'reason' <> 'day' then raise exception 'a timeout failure did not keep its seconds: %', r; end if;
end $$;
reset role;
do $$ begin
  if (select billed_seconds from app.voice_usage where id = (select id from dee_rows where clip_seconds = 9)) <> 0 then raise exception '415 not freed'; end if;
  if (select billed_seconds from app.voice_usage where id = (select id from dee_rows where clip_seconds = 0.5)) <> 0.5 then raise exception 'timeout not kept'; end if;
end $$;

-- 7b. Failed requests count toward the request caps: hal has 10 failed requests this minute, ivy 120 failed today.
select pg_temp.seed('00000000-0000-0000-0000-00000000e0d1', now() - interval '20 seconds', 10, 0, 'failed');
select pg_temp.seed('00000000-0000-0000-0000-00000000e0d2', greatest(app.voice_day_start(now()), now() - interval '5 minutes'), 120, 0, 'failed');
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000e0d1');
do $$
declare r jsonb := public.voice_usage_start(2);
begin
  if (r ->> 'ok')::boolean or r ->> 'reason' <> 'minute' then raise exception 'failed requests skipped the minute cap: %', r; end if;
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-00000000e0d2');
do $$
declare r jsonb := public.voice_usage_start(2);
begin
  if (r ->> 'ok')::boolean or r ->> 'reason' <> 'day' then raise exception 'failed requests skipped the day cap: %', r; end if;
end $$;
reset role;

-- 8. The Central day boundary: eli's 1800 s one second before Central midnight count in the old day (not today);
--    1800 s exactly at Central midnight count today.
select pg_temp.seed('00000000-0000-0000-0000-00000000e0e5', app.voice_day_start(now()) - interval '1 second', 1, 1800);
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000e0e5');
do $$
declare r jsonb := public.voice_usage_start(5);
begin
  if not (r ->> 'ok')::boolean then raise exception 'yesterday''s audio counted today: %', r; end if;
end $$;
reset role;
delete from app.voice_usage where user_id = '00000000-0000-0000-0000-00000000e0e5' and status = 'pending';
select pg_temp.seed('00000000-0000-0000-0000-00000000e0e5', app.voice_day_start(now()), 1, 1800);
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000e0e5');
do $$
declare r jsonb := public.voice_usage_start(5);
begin
  if (r ->> 'ok')::boolean or r ->> 'reason' <> 'day' then raise exception 'audio at Central midnight not counted today: %', r; end if;
end $$;
reset role;

-- 9. The company cap: everyone's audio today, pending included. Fill to 30 s under 10800 (yesterday's does not count).
do $$
declare used numeric := (select coalesce(sum(billed_seconds), 0) from app.voice_usage
                         where created_at >= app.voice_day_start(now()));
begin
  perform pg_temp.seed('00000000-0000-0000-0000-00000000e0a7', greatest(app.voice_day_start(now()), now() - interval '5 minutes'), 1, 10800 - used - 30, 'pending');
end $$;
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000e0f6');
do $$
declare r jsonb;
begin
  r := public.voice_usage_start(40);
  if (r ->> 'ok')::boolean or r ->> 'reason' <> 'company' then raise exception 'company cap not reached: %', r; end if;
  r := public.voice_usage_start(20);
  if not (r ->> 'ok')::boolean then raise exception '20 s under the company cap refused: %', r; end if;
  r := public.voice_usage_start(20);
  if (r ->> 'ok')::boolean or r ->> 'reason' <> 'company' then raise exception 'pending row not counted toward the company cap: %', r; end if;
end $$;
reset role;

-- 10. No audio and no text columns exist.
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'app' and table_name = 'voice_usage'
             and (data_type in ('bytea') or column_name ~ '(text|transcript|audio_data|name|email)$')) then
    raise exception 'voice_usage stores audio or text';
  end if;
end $$;

\o
select 'voice_usage_test passed';
