-- Voice input usage counters for the Leadership Assistant's mic (src/app/api/voice/route.ts).
--
-- One row per voice request. No audio and no text are ever stored: only who, when, how long, and how it ended.
-- Signed-in people have no direct access to the table. The route reaches it only through the two functions below,
-- which act as the signed-in person (user_id is always auth.uid(), never a value the caller chooses), the same pattern
-- as public.assistant_log_question. The caps are fixed here (they match src/lib/voice/voice-limits.ts):
--   10 requests per person in any 60 seconds; 120 requests and 1800 audio seconds per person per Manila day;
--   10800 audio seconds per Manila day for the whole company.
-- Day windows start at Manila midnight (Asia/Manila, UTC+8, no daylight saving), not UTC.
-- Request caps (per minute, per day) count every request the person started: pending, succeeded and failed alike,
-- since each one reached (or was about to reach) the speech provider.
-- Audio caps (person and company) count billed_seconds: a pending row counts as the clip length the browser reported,
-- clamped to 0.5..60 seconds, until it is finished. Pending rows are never released, so a request that crashes before
-- finishing still counts. A succeeded row counts as the provider's audio length. A failed row counts 0 only when the
-- provider clearly rejected it (HTTP 400, 401, 413 or 415); any other failure (a timeout or network failure, 429,
-- a 5xx, a bad answer) keeps its clamped clip length, because the provider may have processed and charged for it.

create table app.voice_usage (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null,
  created_at     timestamptz not null default now(),
  status         text not null default 'pending' check (status in ('pending', 'succeeded', 'failed')),
  clip_seconds   numeric(6, 2) not null check (clip_seconds between 0.5 and 60),
  -- What counts toward the audio caps: the clamped clip length while pending, the provider's length once succeeded.
  billed_seconds numeric(8, 2) not null check (billed_seconds >= 0),
  audio_seconds  numeric(8, 2) check (audio_seconds >= 0),
  http_status    integer check (http_status between 0 and 999),
  error_class    text check (error_class ~ '^[a-z0-9_]{1,60}$'),
  latency_ms     integer check (latency_ms between 0 and 600000),
  finished_at    timestamptz
);
create index voice_usage_user_idx on app.voice_usage (user_id, created_at desc);
create index voice_usage_created_idx on app.voice_usage (created_at desc);

alter table app.voice_usage enable row level security;
alter table app.voice_usage force row level security;
revoke all on app.voice_usage from public, anon, authenticated;
grant all on app.voice_usage to service_role;
-- No policies: nobody reads or writes rows directly from the app.

-- The start of the current Manila day, as an instant.
create function app.voice_manila_day_start(p_at timestamptz)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select (date_trunc('day', p_at at time zone 'Asia/Manila')) at time zone 'Asia/Manila'
$$;
revoke all on function app.voice_manila_day_start(timestamptz) from public, anon, authenticated;

-- Checks every cap and, when under all of them, records a pending request. One step under a lock, so two overlapping
-- requests cannot both slip under a cap. Returns {"ok": true, "id": ...} or
-- {"ok": false, "reason": "minute" | "day" | "company", "retry_after_seconds": n}.
--   28000 not signed in
--   42501 no active role
create function public.voice_usage_start(p_clip_seconds numeric)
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
  v_day := app.voice_manila_day_start(v_now);
  v_next_day := greatest(1, ceil(extract(epoch from (v_day + interval '1 day' - v_now)))::integer);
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

-- Finishes one of the caller's own pending requests. Returns false (and changes nothing) for anyone else's row,
-- a row that is already finished, or an unknown id. A succeeded request then counts as the provider's audio length
-- (or the clip length when the provider gave none). A failed one counts 0 audio seconds after a clear provider
-- rejection (400, 401, 413, 415) and keeps its clip length after any other failure. Every request still counts toward
-- the request caps.
--   28000 not signed in
--   22023 status is not succeeded or failed
create function public.voice_usage_finish(
  p_id            uuid,
  p_status        text,
  p_audio_seconds numeric,
  p_http_status   integer,
  p_error_class   text,
  p_latency_ms    integer
)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user  uuid := (select auth.uid());
  v_count integer;
begin
  if v_user is null then
    raise exception 'not signed in' using errcode = '28000';
  end if;
  if p_status is null or p_status not in ('succeeded', 'failed') then
    raise exception 'invalid status' using errcode = '22023';
  end if;
  update app.voice_usage u set
    status         = p_status,
    audio_seconds  = case when p_audio_seconds is null or p_audio_seconds < 0 then null else least(p_audio_seconds, 999999) end,
    billed_seconds = case
                       when p_status = 'failed' and p_http_status in (400, 401, 413, 415) then 0
                       when p_status = 'failed' then u.clip_seconds
                       when p_audio_seconds is null or p_audio_seconds < 0 then u.clip_seconds
                       else least(p_audio_seconds, 999999)
                     end,
    http_status    = case when p_http_status between 0 and 999 then p_http_status else null end,
    error_class    = case when p_error_class ~ '^[a-z0-9_]{1,60}$' then p_error_class else null end,
    latency_ms     = case when p_latency_ms between 0 and 600000 then p_latency_ms else null end,
    finished_at    = now()
  where u.id = p_id and u.user_id = v_user and u.status = 'pending';
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;
revoke all on function public.voice_usage_finish(uuid, text, numeric, integer, text, integer) from public, anon;
grant execute on function public.voice_usage_finish(uuid, text, numeric, integer, text, integer) to authenticated, service_role;
