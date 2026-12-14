-- Every L10 scorecard gets the new week's column by itself every Sunday, not only the BCS DM L10's.
--
-- Pau, 14 Dec 2026: "can you check if metrics in bubbles, sunny and leadership hub auto add a column every sunday?
-- i think we have it in bubble but lets do sunny and leadership hub too and all meetings". 20261231120000 switched the
-- Sunday job on for bcs-dm only, so on Sunday 13 Dec every other meeting (the BCS GM L10 in Ask Bubbles, the STC DM
-- and SD L10s in Ask Sunny, the Leadership and Maintenance L10s in the Hub) still ended at 6 Dec.
--
-- This is the SQL production ran on 14 Dec 2026 (supabase_migrations version 20261214120710, same name). It replaced
-- an earlier draft of this file (a list of meetings plus a trigger) that was merged in #172 but never applied.
--
-- 1. l10.auto_add_scorecard_weeks runs for every meeting in l10.meeting_state: the list of meetings is gone, so a
--    meeting added later is covered too. Everything else is as in 20261231120000 (idempotent, a meeting with no week
--    endings is left alone, saved the way a save is), except:
-- 2. a missed stretch is caught up to 26 weeks in one run (was 8), so a meeting idle since the summer (Maintenance,
--    last week 9 Aug) is brought up to date in one go, and a scorecard with no weekEndings key at all is skipped
--    (`is distinct from`: `<>` against null let it through).
-- 3. l10.scorecard_auto_weeks is dropped. The pg_cron job (Sundays 06:07 UTC) is unchanged.
-- On 14 Dec the job was then run once by hand, adding the 7 Dec – 13 Dec column to the seven meetings that lacked it.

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
