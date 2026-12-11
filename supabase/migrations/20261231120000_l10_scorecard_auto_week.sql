-- The BCS DM L10 scorecard gets the new week's column by itself every Sunday.
--
-- The owner, 11 Dec 2026: "Auto-add next week's row to L10 (BCS-DM1) metrics every Sunday". Until now a week was
-- added only when someone pressed "+ Add week" on the scorecard.
--
-- Week columns are week-ending Sundays (MM/DD/YYYY in the document's weekEndings; the page shows "30 Nov – 6 Dec").
--
-- 1. l10.scorecard_auto_weeks: the meetings whose scorecard is extended automatically (seeded: bcs-dm). Another
--    meeting is turned on by adding its key here with SQL. Closed to every API role.
-- 2. l10.auto_add_scorecard_weeks(p_now): for each of those meetings, adds a week column (exactly as "+ Add week",
--    addWeek in src/lib/meetings/doc.ts: the next week ending is the last one + 7 days, weekCount follows, every
--    metric row gets an empty cell) until the last week ending is the Sunday on or before p_now in Central time.
--    So on Sunday 13 Dec the column "7 Dec – 13 Dec" appears, ready for that week's numbers. Idempotent: run twice,
--    or after someone already pressed "+ Add week", it adds nothing. A missed Sunday is caught up (at most 8 weeks in
--    one run). A meeting with no week endings yet is left alone. Saved the way a save is: the replaced version goes
--    to history, version + 1 (open pages reload and keep what they were typing), saved by nobody.
-- 3. Scheduled with pg_cron (enabled on the Hub project) every Sunday at 00:07 Central (06:07 UTC; 01:07 during
--    daylight time, still Sunday). Not callable through the Data API.

create table l10.scorecard_auto_weeks (
  meeting_key text primary key references l10.meetings(key) on delete cascade,
  added_at    timestamptz not null default now()
);
alter table l10.scorecard_auto_weeks enable row level security;
revoke all on l10.scorecard_auto_weeks from public, anon, authenticated, service_role;

insert into l10.scorecard_auto_weeks (meeting_key)
select key from l10.meetings where key = 'bcs-dm';

/* MM/DD/YYYY, as the page writes it; null if it is not one. */
create function l10._week_ending_date(p text)
returns date language plpgsql immutable set search_path = ''
as $$
begin
  if p is null or p !~ '^\d{2}/\d{2}/\d{4}$' then return null; end if;
  return to_date(p, 'MM/DD/YYYY');
exception when others then
  return null;
end;
$$;
revoke all on function l10._week_ending_date(text) from public, anon, authenticated, service_role;

create function l10.auto_add_scorecard_weeks(p_now timestamptz default now())
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  r        record;
  today    date := (p_now at time zone 'America/Chicago')::date;
  sunday   date;
  endings  jsonb;
  last_day date;
  added    integer;
  target   integer;
  changed  integer := 0;
begin
  sunday := today - extract(dow from today)::integer;
  for r in
    select s.meeting_key, s.data, s.version, s.updated_at, s.updated_by
      from l10.meeting_state s
      join l10.scorecard_auto_weeks a on a.meeting_key = s.meeting_key
     order by s.meeting_key
       for update of s skip locked
  loop
    if jsonb_typeof(r.data->'weekEndings') <> 'array' or jsonb_array_length(r.data->'weekEndings') = 0 then continue; end if;
    endings := r.data->'weekEndings';
    last_day := l10._week_ending_date(endings->>(jsonb_array_length(endings) - 1));
    if last_day is null then continue; end if;

    added := 0;
    while last_day < sunday and added < 8 loop
      last_day := last_day + 7;
      endings := endings || to_jsonb(to_char(last_day, 'MM/DD/YYYY'));
      added := added + 1;
    end loop;
    if added = 0 then continue; end if;

    target := jsonb_array_length(endings);
    insert into l10.meeting_state_history (meeting_key, version, data, saved_at, saved_by)
    values (r.meeting_key, r.version, r.data, r.updated_at, r.updated_by);
    update l10.meeting_state
       set data = r.data
                  || jsonb_build_object('weekEndings', endings, 'weekCount', target)
                  || case when jsonb_typeof(r.data->'scorecard') = 'array' then jsonb_build_object('scorecard', (
                       select coalesce(jsonb_agg(
                                case when jsonb_typeof(row_->'weeks') = 'array' and jsonb_array_length(row_->'weeks') < target
                                  then jsonb_set(row_, '{weeks}', (row_->'weeks') || (
                                         select jsonb_agg('null'::jsonb) from generate_series(1, target - jsonb_array_length(row_->'weeks'))))
                                  else row_ end
                                order by n), '[]'::jsonb)
                         from jsonb_array_elements(r.data->'scorecard') with ordinality as x(row_, n)))
                     else '{}'::jsonb end,
           version = r.version + 1,
           updated_at = now(),
           updated_by = null
     where meeting_key = r.meeting_key;
    changed := changed + 1;
  end loop;
  return changed;
end;
$$;
revoke all on function l10.auto_add_scorecard_weeks(timestamptz) from public, anon, authenticated, service_role;

-- Every Sunday 06:07 UTC (00:07 Central standard time, 01:07 daylight time), where pg_cron is enabled.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('l10-scorecard-auto-week', '7 6 * * 0', 'select l10.auto_add_scorecard_weeks()');
  else
    raise notice 'pg_cron is not enabled: l10.auto_add_scorecard_weeks() is installed but not scheduled.';
  end if;
end $$;
