-- Every L10 scorecard gets the new week's column by itself every Sunday, not only the BCS DM L10's.
--
-- Pau, 14 Dec 2026: "can you check if metrics in bubbles, sunny and leadership hub auto add a column every sunday?
-- i think we have it in bubble but lets do sunny and leadership hub too and all meetings". 20261231120000 switched the
-- Sunday job on for bcs-dm only, so on Sunday 13 Dec every other meeting (the BCS GM L10 in Ask Bubbles, the STC DM
-- and SD L10s in Ask Sunny, the Leadership and Maintenance L10s in the Hub) still ended at 6 Dec.
--
-- 1. Every meeting is put on l10.scorecard_auto_weeks.
-- 2. A meeting added later is put on it too (trigger on l10.meetings). Taking one off stays a SQL delete.
-- 3. The job runs once now, so the missed "7 Dec – 13 Dec" column appears today rather than next Sunday. The job is
--    unchanged (20261231120000): idempotent, a meeting with no week endings is left alone, at most 8 weeks per run.

insert into l10.scorecard_auto_weeks (meeting_key)
select key from l10.meetings
on conflict (meeting_key) do nothing;

create function l10._scorecard_auto_weeks_for_new_meeting()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into l10.scorecard_auto_weeks (meeting_key) values (new.key) on conflict (meeting_key) do nothing;
  return new;
end;
$$;
revoke all on function l10._scorecard_auto_weeks_for_new_meeting() from public, anon, authenticated, service_role;

create trigger scorecard_auto_weeks_for_new_meeting
  after insert on l10.meetings
  for each row execute function l10._scorecard_auto_weeks_for_new_meeting();

select l10.auto_add_scorecard_weeks();
