-- Every L10 a person attends on the Ask apps' Calendar, and a day set from there (docs/calendar-design.md §5e).
--
-- The owner, 27 Nov 2026, on Ask Sunny's Calendar (signed in as an admin, only "STC DM L10" plotted): "can u ask it to
-- plot the calendar pls for all meetings recurring DM L10 etc". The partner calendar and meeting-schedules readers were
-- limited to l10.partner_meetings, the list of meetings an Ask app may OPEN (read and save their content). The
-- Leadership and Maintenance L10s are on neither app's list, so they never reached either Calendar.
--
-- 1. l10.partner_calendar_meetings(partner_id, meeting_key): meetings an Ask app may SHOW on its Calendar (name, day,
--    time, length, attendees) without opening them. Seeded with the Leadership and Maintenance L10s for both apps.
--    Content access is unchanged: l10.partner_meetings alone still decides what an app may open, and every content
--    reader, writer and file path still checks it.
-- 2. l10._partner_calendar_keys(partner): that partner's openable meetings plus its calendar-only ones.
-- 3. public.l10_partner_calendar and l10_partner_meeting_schedules now read that wider list, still AND the person's
--    role (app.has_role_for), and mark each row opens_in_app (true only for openable meetings), so the app links the
--    others to the Leadership Hub instead of its own L10 tab. Bubbles never sees an STC meeting, Sunny never a BCS one.
-- 4. public.l10_partner_set_meeting_schedule(partner, email, key, weekday, time, minutes): an Ask app sets a day, time
--    and length for a hub admin, on a meeting on that app's calendar list; the same checks as l10_set_meeting_schedule.
--    The Hub stays the one place a schedule is stored, so all three apps follow it.

/* ── 1. Calendar-only list ─────────────────────────────────────────────── */

create table l10.partner_calendar_meetings (
  partner_id  text not null check (partner_id in ('ask-sunny', 'ask-bubbles')),
  meeting_key text not null references l10.meetings (key) on delete cascade,
  note        text,
  primary key (partner_id, meeting_key)
);
alter table l10.partner_calendar_meetings enable row level security;
revoke all on l10.partner_calendar_meetings from public, anon, authenticated;
grant select on l10.partner_calendar_meetings to service_role;

insert into l10.partner_calendar_meetings (partner_id, meeting_key, note) values
  ('ask-sunny',   'leadership',  'Ask Sunny Calendar: Leadership L10 (shown, opened in the Hub)'),
  ('ask-sunny',   'maintenance', 'Ask Sunny Calendar: Maintenance L10 (shown, opened in the Hub)'),
  ('ask-bubbles', 'leadership',  'Ask Bubbles Calendar: Leadership L10 (shown, opened in the Hub)'),
  ('ask-bubbles', 'maintenance', 'Ask Bubbles Calendar: Maintenance L10 (shown, opened in the Hub)')
on conflict do nothing;

/* ── 2. Keys ───────────────────────────────────────────────────────────── */

create function l10._partner_calendar_keys(p_partner text)
returns text[]
language sql stable security definer set search_path = ''
as $$
  select coalesce(array_agg(k order by k), '{}'::text[]) from (
    select meeting_key as k from l10.partner_meetings where partner_id = p_partner
    union
    select meeting_key from l10.partner_calendar_meetings where partner_id = p_partner) s
$$;
revoke all on function l10._partner_calendar_keys(text) from public, anon, authenticated, service_role;

-- Each row of a reader's list, with opens_in_app: may this app open the meeting itself?
create function l10._mark_opens_in_app(p_rows jsonb, p_partner text)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(e || jsonb_build_object('opens_in_app', (e ->> 'key') = any (l10._partner_keys(p_partner))) order by i), '[]'::jsonb)
  from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) with ordinality as t(e, i)
$$;
revoke all on function l10._mark_opens_in_app(jsonb, text) from public, anon, authenticated, service_role;

/* ── 3. Readers ────────────────────────────────────────────────────────── */

create or replace function public.l10_partner_calendar(p_partner text, p_email text, p_from date, p_to date)
returns jsonb
language sql stable security definer set search_path = ''
as $$ select l10._mark_opens_in_app(l10._calendar_as(l10._partner_user(p_email), l10._partner_calendar_keys(p_partner), p_from, p_to), p_partner) $$;
revoke all on function public.l10_partner_calendar(text, text, date, date) from public, anon, authenticated;
grant execute on function public.l10_partner_calendar(text, text, date, date) to service_role;

create or replace function public.l10_partner_meeting_schedules(p_partner text, p_email text)
returns jsonb
language sql stable security definer set search_path = ''
as $$ select l10._mark_opens_in_app(l10._schedules_as(l10._partner_user(p_email), l10._partner_calendar_keys(p_partner)), p_partner) $$;
revoke all on function public.l10_partner_meeting_schedules(text, text) from public, anon, authenticated;
grant execute on function public.l10_partner_meeting_schedules(text, text) to service_role;

/* ── 4. Setting a day from an Ask app ──────────────────────────────────── */

create function public.l10_partner_set_meeting_schedule(p_partner text, p_email text, p_meeting_key text, p_weekday smallint, p_time time, p_minutes smallint)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := l10._partner_user(p_email);
begin
  if v_user is null or not app.has_role_for(v_user, 'hub_admin') then
    raise exception 'only hub admins can change a meeting''s schedule' using errcode = '42501';
  end if;
  if p_meeting_key is null or not (p_meeting_key = any (l10._partner_calendar_keys(p_partner))) then
    raise exception 'that meeting is not on this app''s calendar' using errcode = '42501';
  end if;
  if p_weekday is not null and p_weekday not between 0 and 6 then
    raise exception 'the weekday must be 0 (Sunday) to 6' using errcode = '22023';
  end if;
  if p_minutes is not null and p_minutes not between 5 and 480 then
    raise exception 'the length must be 5 to 480 minutes' using errcode = '22023';
  end if;
  update l10.meetings set schedule_weekday = p_weekday, schedule_time = p_time, schedule_minutes = p_minutes
   where key = p_meeting_key;
  if not found then
    raise exception 'unknown meeting' using errcode = '22023';
  end if;
  return jsonb_build_object('key', p_meeting_key, 'weekday', p_weekday, 'time', to_char(p_time, 'HH24:MI'), 'minutes', p_minutes);
end;
$$;
revoke all on function public.l10_partner_set_meeting_schedule(text, text, text, smallint, time, smallint) from public, anon, authenticated;
grant execute on function public.l10_partner_set_meeting_schedule(text, text, text, smallint, time, smallint) to service_role;
