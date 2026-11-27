-- Meeting details for the Calendar (docs/calendar-design.md §5d): each L10's day, Central start time and length, for the
-- detail panel, the "No day set" list and the assistants, in the Hub and through the partner API.
--
-- 1. The schedule seed matches Bloom Growth. 20261212120000 seeded each weekday from the old cadence text; Bloom Growth
--    has the STC DM L10 on Mondays and the Maintenance L10 on Wednesdays (checked 26 Nov 2026; the live Hub was set to
--    these the same day). Only a row still on its old seeded day changes, so a schedule a hub admin has set since is
--    kept. The Maintenance L10 really meets every two to four weeks; the calendar shows it weekly, as Bloom lists it.
-- 2. l10._schedules_as(user, keys): every meeting the person holds the role for (app.has_role_for: a member of that
--    L10, or hub_admin), optionally limited to keys, with its weekday (null = no day set), Central start time (null =
--    time not set), minutes and time zone. Names and schedule only: never meeting content, never who holds the role
--    (the meeting's attendees are the Hub's display list, src/lib/meetings/config.ts, added by the caller).
-- 3. public.l10_my_meeting_schedules(): the Hub's own page and assistant, as the signed-in person.
--    public.l10_partner_meeting_schedules(partner, email): service_role only, also limited to that partner's allowlist
--    (l10.partner_meetings). An unknown email gets an empty list, the same as a person with no meetings.

/* ── 1. Bloom Growth's days ────────────────────────────────────────────── */

update l10.meetings set schedule_weekday = 1, cadence = 'Mondays · 90 min'
 where key = 'stc-dm' and schedule_weekday = 2 and cadence = 'Tuesdays · 90 min';
update l10.meetings set schedule_weekday = 3, cadence = 'Wednesdays · 60 min'
 where key = 'maintenance' and schedule_weekday = 4 and cadence = 'Thursdays · 60 min';

/* ── 2. Schedules ──────────────────────────────────────────────────────── */

create function l10._schedules_as(p_user uuid, p_keys text[])
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'key', m.key,
           'name', m.name,
           'team', m.team,
           'cadence', m.cadence,
           'weekday', m.schedule_weekday,
           'start_time', to_char(m.schedule_time, 'HH24:MI'),
           'minutes', m.schedule_minutes,
           'tz', m.schedule_tz)
         order by m.key), '[]'::jsonb)
  from l10.meetings m
  where p_user is not null
    and (p_keys is null or m.key = any (p_keys))
    and app.has_role_for(p_user, l10.role_for(m.key))
$$;
revoke all on function l10._schedules_as(uuid, text[]) from public, anon, authenticated, service_role;

/* ── 3. Readers ────────────────────────────────────────────────────────── */

create function public.l10_my_meeting_schedules()
returns jsonb
language sql stable security definer set search_path = ''
as $$ select l10._schedules_as((select auth.uid()), null) $$;
revoke all on function public.l10_my_meeting_schedules() from public, anon;
grant execute on function public.l10_my_meeting_schedules() to authenticated;

create function public.l10_partner_meeting_schedules(p_partner text, p_email text)
returns jsonb
language sql stable security definer set search_path = ''
as $$ select l10._schedules_as(l10._partner_user(p_email), l10._partner_keys(p_partner)) $$;
revoke all on function public.l10_partner_meeting_schedules(text, text) from public, anon, authenticated;
grant execute on function public.l10_partner_meeting_schedules(text, text) to service_role;
