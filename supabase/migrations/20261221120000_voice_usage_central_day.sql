-- The voice caps' day is US Central (America/Chicago), not Manila.
--
-- The owner, 27 Nov 2026, asked whether the voice daily limit should reset at Manila or Central midnight: "central".
-- 20261214120000_voice_usage.sql counted the day from Manila midnight (16:00 UTC), which for a manager in Central time
-- reset the day mid-morning. Central has daylight saving, so the day start is Postgres's own zone maths
-- (`at time zone 'America/Chicago'`), never a fixed offset: a day is 23 hours in March and 25 in November. The day
-- refusal's retry_after_seconds now counts to the next Central midnight; it was v_day + interval '1 day', which is
-- an hour out on a change day.
--
-- voice_usage_start keeps its signature, grants and every cap; only the day changes. The table and its rows are
-- unchanged. app.voice_manila_day_start is dropped (nothing else uses it).
--
-- Rollback: re-run app.voice_manila_day_start and public.voice_usage_start from 20261214120000_voice_usage.sql, then
--   drop function if exists app.voice_next_day_start(timestamptz);
--   drop function if exists app.voice_day_start(timestamptz);

-- The start of the Central day that p_at falls in, as an instant.
create function app.voice_day_start(p_at timestamptz)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select (date_trunc('day', p_at at time zone 'America/Chicago')) at time zone 'America/Chicago'
$$;
revoke all on function app.voice_day_start(timestamptz) from public, anon, authenticated;

-- The start of the next Central day: 23, 24 or 25 hours after p_at's day began.
create function app.voice_next_day_start(p_at timestamptz)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select app.voice_day_start(app.voice_day_start(p_at) + interval '36 hours')
$$;
revoke all on function app.voice_next_day_start(timestamptz) from public, anon, authenticated;

create or replace function public.voice_usage_start(p_clip_seconds numeric)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user        uuid := (select auth.uid());
  v_now         timestamptz := clock_timestamp();
  v_day         timestamptz;
  v_clip        numeric;
  v_minute      integer;
  v_oldest      timestamptz;
  v_day_count   integer;
  v_day_secs    numeric;
  v_company     numeric;
  v_next_day    integer;
  v_id          uuid;
begin
  if v_user is null then
    raise exception 'not signed in' using errcode = '28000';
  end if;
  if not exists (
    select 1 from app.user_roles ur where ur.user_id = v_user and (ur.expires_at is null or ur.expires_at > now())
  ) then
    raise exception 'no active role' using errcode = '42501';
  end if;

  -- One company-wide lock for the count-then-insert, held until the transaction ends.
  perform pg_advisory_xact_lock(hashtext('app.voice_usage'));
  v_now := clock_timestamp();
  v_day := app.voice_day_start(v_now);
  -- Until the next Central midnight: 23, 24 or 25 hours after this day began, never a fixed '1 day'.
  v_next_day := greatest(1, ceil(extract(epoch from (app.voice_next_day_start(v_now) - v_now)))::integer);
  -- A missing or NaN length counts as the longest clip (NaN sorts above every number in Postgres).
  v_clip := least(greatest(coalesce(p_clip_seconds, 60), 0.5), 60);

  select count(*), min(created_at) into v_minute, v_oldest
  from app.voice_usage
  where user_id = v_user and created_at > v_now - interval '60 seconds';
  if v_minute >= 10 then
    return jsonb_build_object('ok', false, 'reason', 'minute',
      'retry_after_seconds', greatest(1, ceil(extract(epoch from (v_oldest + interval '60 seconds' - v_now)))::integer));
  end if;

  select count(*), coalesce(sum(billed_seconds), 0) into v_day_count, v_day_secs
  from app.voice_usage
  where user_id = v_user and created_at >= v_day;
  if v_day_count >= 120 or v_day_secs + v_clip > 1800 then
    return jsonb_build_object('ok', false, 'reason', 'day', 'retry_after_seconds', v_next_day);
  end if;

  select coalesce(sum(billed_seconds), 0) into v_company
  from app.voice_usage
  where created_at >= v_day;
  if v_company + v_clip > 10800 then
    return jsonb_build_object('ok', false, 'reason', 'company', 'retry_after_seconds', v_next_day);
  end if;

  insert into app.voice_usage (user_id, created_at, clip_seconds, billed_seconds)
  values (v_user, v_now, v_clip, v_clip)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;
revoke all on function public.voice_usage_start(numeric) from public, anon;
grant execute on function public.voice_usage_start(numeric) to authenticated, service_role;

drop function if exists app.voice_manila_day_start(timestamptz);
