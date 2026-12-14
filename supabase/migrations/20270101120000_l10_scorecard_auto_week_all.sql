-- Every L10's scorecard gets the new week's column by itself every Sunday, not only the BCS DM L10's.
--
-- The owner, 14 Dec 2026: "Add the next week automatically every Sunday in all L10s." 20261231120000 did it for the
-- meetings listed in l10.scorecard_auto_weeks (only bcs-dm). Now:
--
-- 1. l10.auto_add_scorecard_weeks(p_now) runs over every meeting's saved document (l10.meeting_state), so a meeting
--    added later is included with nothing to switch on. What it adds is unchanged: exactly "+ Add week" (addWeek in
--    src/lib/meetings/doc.ts) until the last week ending is the Sunday on or before p_now in Central time; idempotent;
--    a meeting with no week endings yet is left alone; saved the way a save is (history row, version + 1, by nobody).
-- 2. A meeting that fell behind is caught up in one run, up to 26 weeks (was 8): the Maintenance L10 stopped at the
--    week ending 9 Aug 2026, 18 weeks back, and would otherwise take three Sundays to catch up.
-- 3. l10.scorecard_auto_weeks is no longer read and is dropped.
-- The pg_cron job l10-scorecard-auto-week (Sundays 06:07 UTC, 00:07 Central) already calls this function: unchanged.

create or replace function l10.auto_add_scorecard_weeks(p_now timestamptz default now())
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
     order by s.meeting_key
       for update of s skip locked
  loop
    if jsonb_typeof(r.data->'weekEndings') is distinct from 'array' or jsonb_array_length(r.data->'weekEndings') = 0 then continue; end if;
    endings := r.data->'weekEndings';
    last_day := l10._week_ending_date(endings->>(jsonb_array_length(endings) - 1));
    if last_day is null then continue; end if;

    added := 0;
    while last_day < sunday and added < 26 loop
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

drop table l10.scorecard_auto_weeks;
