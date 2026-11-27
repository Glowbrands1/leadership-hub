-- Edit a meeting's time every week or only on one date, from any of the three apps, and tell its attendees
-- (docs/calendar-design.md §5f).
--
-- The owner, 27 Nov 2026, on a day panel showing "Time not set · STC DM L10": "ability to edit times pls and make it
-- recurring or just for that specific time and get people notified for time changes if they are attendee for ALL apps".
--
-- 1. Who may change a time: the meeting's attendees (its role) and hub admins (app.has_role_for), on every path. Until
--    now only hub admins could (20261212120000, 20261216120000).
-- 2. "Every week": l10._set_schedule_as changes the weekly day, time and length (public.l10_set_meeting_schedule for the
--    Hub; public.l10_partner_set_meeting_schedule for an Ask app, still limited to that app's calendar list).
-- 3. "Only this date": l10.meeting_occurrences holds a dated override (a new time and length, or cancelled) for one
--    occurrence, leaving the weekly schedule alone. l10._set_occurrence_as writes or clears it
--    (public.l10_set_meeting_occurrence, public.l10_partner_set_meeting_occurrence). The date must be one the meeting
--    falls on.
-- 4. Every calendar applies the overrides: l10._calendar_as drops a cancelled occurrence and uses an override's time and
--    length, marking it one_off. The AI readers read the same rows.
-- 5. Every attendee (the meeting's role holders) except the person who made the change gets an in-app note,
--    kind schedule_changed (on by default; a person can turn it off), saying old -> new and whether it is weekly or
--    that date only ("Every week: from Mon · time not set · 90 min to Mon 10:00 AM · 90 min"). Admins are told only if they also attend. The Ask apps show the Hub's notes for the meetings they
--    open, as for every other kind.

/* ── Notification kind ─────────────────────────────────────────────────── */

alter table app.notifications drop constraint notifications_kind_check;
alter table app.notifications add constraint notifications_kind_check check (kind in
  ('mention','todo_assigned','rock_added','rock_changed','issue_added','issue_solved',
   'item_added','item_resolved','item_archived','schedule_changed',
   'recap_saved','ai_suggestion','edited','message','more'));

alter table app.notification_prefs drop constraint notification_prefs_kind_check;
alter table app.notification_prefs add constraint notification_prefs_kind_check check (kind in
  ('mention','todo_assigned','rock_added','rock_changed','issue_added','issue_solved',
   'item_added','item_resolved','item_archived','schedule_changed',
   'recap_saved','ai_suggestion','edited','message'));

create or replace function app.notification_default(p_kind text)
returns boolean language sql immutable set search_path = ''
as $$ select p_kind in ('mention','todo_assigned','rock_added','rock_changed','issue_added','issue_solved',
                        'item_added','item_resolved','item_archived','schedule_changed',
                        'recap_saved','ai_suggestion','message','more') $$;

create or replace function public.notification_prefs_get()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_object_agg(k.kind, coalesce(p.enabled, app.notification_default(k.kind)))
  from (values ('mention'), ('todo_assigned'), ('rock_added'), ('rock_changed'), ('issue_added'),
               ('issue_solved'), ('item_added'), ('item_resolved'), ('item_archived'), ('schedule_changed'),
               ('recap_saved'), ('ai_suggestion'), ('edited'), ('message')) as k (kind)
  left join app.notification_prefs p on p.user_id = (select auth.uid()) and p.kind = k.kind
  where (select auth.uid()) is not null
$$;

create or replace function public.notification_prefs_set(p_kind text, p_enabled boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  if p_kind is null or p_enabled is null
     or p_kind not in ('mention','todo_assigned','rock_added','rock_changed','issue_added','issue_solved',
                       'item_added','item_resolved','item_archived','schedule_changed',
                       'recap_saved','ai_suggestion','edited','message') then
    raise exception 'unknown notification kind' using errcode = '22023';
  end if;
  insert into app.notification_prefs (user_id, kind, enabled) values ((select auth.uid()), p_kind, p_enabled)
  on conflict (user_id, kind) do update set enabled = excluded.enabled;
end;
$$;

/* ── Wording and notes ─────────────────────────────────────────────────── */

-- "Mon 10:00 AM · 90 min", "Tue · time not set · 60 min", "no day set".
create function l10._schedule_words(p_weekday smallint, p_time time, p_minutes smallint)
returns text language sql immutable set search_path = ''
as $$
  select case when p_weekday is null then 'no day set'
    else (array['Sun','Mon','Tue','Wed','Thu','Fri','Sat'])[p_weekday + 1]
         || case when p_time is null then ' · time not set' else ' ' || ltrim(to_char(p_time, 'HH12:MI AM'), '0') end
         || case when p_minutes is null then '' else ' · ' || p_minutes || ' min' end
  end
$$;

-- "10:00 AM · 90 min", "time not set", "cancelled".
create function l10._time_words(p_time time, p_minutes smallint, p_cancelled boolean)
returns text language sql immutable set search_path = ''
as $$
  select case when p_cancelled then 'cancelled'
    else coalesce(ltrim(to_char(p_time, 'HH12:MI AM'), '0'), 'time not set')
         || case when p_minutes is null then '' else ' · ' || p_minutes || ' min' end
  end
$$;

-- A note to every attendee of the meeting (its role holders) except the person who made the change.
create function l10._notify_schedule_change(p_key text, p_item text, p_excerpt text, p_actor uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare r record; actor_name text := l10.display_name_of(p_actor);
begin
  for r in select distinct ur.user_id from app.user_roles ur
            where ur.role = l10.role_for(p_key) and ur.user_id is distinct from p_actor loop
    perform l10.notif_emit(r.user_id, 'schedule_changed', p_key, p_item, left(p_excerpt, 140), p_actor, actor_name);
  end loop;
end;
$$;

/* ── Every week ────────────────────────────────────────────────────────── */

create function l10._set_schedule_as(p_user uuid, p_meeting_key text, p_weekday smallint, p_time time, p_minutes smallint)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare old l10.meetings%rowtype;
begin
  if p_user is null or p_meeting_key is null or not app.has_role_for(p_user, l10.role_for(p_meeting_key)) then
    raise exception 'only this meeting''s attendees and admins can change its time' using errcode = '42501';
  end if;
  if p_weekday is not null and p_weekday not between 0 and 6 then
    raise exception 'the weekday must be 0 (Sunday) to 6' using errcode = '22023';
  end if;
  if p_minutes is not null and p_minutes not between 5 and 480 then
    raise exception 'the length must be 5 to 480 minutes' using errcode = '22023';
  end if;
  select * into old from l10.meetings where key = p_meeting_key for update;
  if not found then
    raise exception 'unknown meeting' using errcode = '22023';
  end if;
  update l10.meetings set schedule_weekday = p_weekday, schedule_time = p_time, schedule_minutes = p_minutes
   where key = p_meeting_key;
  if old.schedule_weekday is distinct from p_weekday or old.schedule_time is distinct from p_time
     or old.schedule_minutes is distinct from p_minutes then
    perform l10._notify_schedule_change(p_meeting_key, 'schedule:weekly',
      'Every week: from ' || l10._schedule_words(old.schedule_weekday, old.schedule_time, old.schedule_minutes)
        || ' to ' || l10._schedule_words(p_weekday, p_time, p_minutes),
      p_user);
  end if;
  return jsonb_build_object('key', p_meeting_key, 'weekday', p_weekday, 'time', to_char(p_time, 'HH24:MI'), 'minutes', p_minutes);
end;
$$;
revoke all on function l10._set_schedule_as(uuid, text, smallint, time, smallint) from public, anon, authenticated, service_role;

create or replace function public.l10_set_meeting_schedule(p_meeting_key text, p_weekday smallint, p_time time, p_minutes smallint)
returns jsonb
language sql security definer set search_path = ''
as $$ select l10._set_schedule_as((select auth.uid()), p_meeting_key, p_weekday, p_time, p_minutes) $$;
revoke all on function public.l10_set_meeting_schedule(text, smallint, time, smallint) from public, anon;
grant execute on function public.l10_set_meeting_schedule(text, smallint, time, smallint) to authenticated;

create or replace function public.l10_partner_set_meeting_schedule(p_partner text, p_email text, p_meeting_key text, p_weekday smallint, p_time time, p_minutes smallint)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  if p_meeting_key is null or not (p_meeting_key = any (l10._partner_calendar_keys(p_partner))) then
    raise exception 'that meeting is not on this app''s calendar' using errcode = '42501';
  end if;
  return l10._set_schedule_as(l10._partner_user(p_email), p_meeting_key, p_weekday, p_time, p_minutes);
end;
$$;
revoke all on function public.l10_partner_set_meeting_schedule(text, text, text, smallint, time, smallint) from public, anon, authenticated;
grant execute on function public.l10_partner_set_meeting_schedule(text, text, text, smallint, time, smallint) to service_role;

/* ── Only this date ────────────────────────────────────────────────────── */

create table l10.meeting_occurrences (
  meeting_key text not null references l10.meetings (key) on delete cascade,
  on_date     date not null,
  start_time  time,
  minutes     smallint check (minutes between 5 and 480),
  cancelled   boolean not null default false,
  updated_by  uuid,
  updated_at  timestamptz not null default now(),
  primary key (meeting_key, on_date)
);
alter table l10.meeting_occurrences enable row level security;
revoke all on l10.meeting_occurrences from public, anon, authenticated;
grant select on l10.meeting_occurrences to service_role;

-- Set one date's time and length, or cancel it; with no time, no length and not cancelled, the date goes back to the
-- weekly schedule.
create function l10._set_occurrence_as(p_user uuid, p_meeting_key text, p_date date, p_time time, p_minutes smallint, p_cancelled boolean)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare m l10.meetings%rowtype; old l10.meeting_occurrences%rowtype; had boolean; clear boolean;
        before_words text; after_words text;
begin
  if p_user is null or p_meeting_key is null or not app.has_role_for(p_user, l10.role_for(p_meeting_key)) then
    raise exception 'only this meeting''s attendees and admins can change its time' using errcode = '42501';
  end if;
  select * into m from l10.meetings where key = p_meeting_key;
  if not found then
    raise exception 'unknown meeting' using errcode = '22023';
  end if;
  if p_date is null or m.schedule_weekday is null or extract(dow from p_date) <> m.schedule_weekday then
    raise exception 'the meeting does not fall on that date' using errcode = '22023';
  end if;
  if p_minutes is not null and p_minutes not between 5 and 480 then
    raise exception 'the length must be 5 to 480 minutes' using errcode = '22023';
  end if;
  clear := coalesce(p_cancelled, false) = false and p_time is null and p_minutes is null;
  select * into old from l10.meeting_occurrences where meeting_key = p_meeting_key and on_date = p_date for update;
  had := found;
  before_words := case when had then l10._time_words(coalesce(old.start_time, m.schedule_time), coalesce(old.minutes, m.schedule_minutes), old.cancelled)
                       else l10._time_words(m.schedule_time, m.schedule_minutes, false) end;
  if clear then
    delete from l10.meeting_occurrences where meeting_key = p_meeting_key and on_date = p_date;
    after_words := l10._time_words(m.schedule_time, m.schedule_minutes, false);
  else
    insert into l10.meeting_occurrences (meeting_key, on_date, start_time, minutes, cancelled, updated_by, updated_at)
    values (p_meeting_key, p_date, p_time, p_minutes, coalesce(p_cancelled, false), p_user, now())
    on conflict (meeting_key, on_date) do update
      set start_time = excluded.start_time, minutes = excluded.minutes, cancelled = excluded.cancelled,
          updated_by = excluded.updated_by, updated_at = now();
    after_words := l10._time_words(coalesce(p_time, m.schedule_time), coalesce(p_minutes, m.schedule_minutes), coalesce(p_cancelled, false));
  end if;
  if before_words is distinct from after_words then
    perform l10._notify_schedule_change(p_meeting_key, 'schedule:' || to_char(p_date, 'YYYY-MM-DD'),
      to_char(p_date, 'Dy, Mon FMDD') || ' only: from ' || before_words || ' to ' || after_words, p_user);
  end if;
  return jsonb_build_object('key', p_meeting_key, 'date', to_char(p_date, 'YYYY-MM-DD'), 'cleared', clear);
end;
$$;
revoke all on function l10._set_occurrence_as(uuid, text, date, time, smallint, boolean) from public, anon, authenticated, service_role;

create function public.l10_set_meeting_occurrence(p_meeting_key text, p_date date, p_time time, p_minutes smallint, p_cancelled boolean)
returns jsonb
language sql security definer set search_path = ''
as $$ select l10._set_occurrence_as((select auth.uid()), p_meeting_key, p_date, p_time, p_minutes, p_cancelled) $$;
revoke all on function public.l10_set_meeting_occurrence(text, date, time, smallint, boolean) from public, anon;
grant execute on function public.l10_set_meeting_occurrence(text, date, time, smallint, boolean) to authenticated;

create function public.l10_partner_set_meeting_occurrence(p_partner text, p_email text, p_meeting_key text, p_date date, p_time time, p_minutes smallint, p_cancelled boolean)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  if p_meeting_key is null or not (p_meeting_key = any (l10._partner_calendar_keys(p_partner))) then
    raise exception 'that meeting is not on this app''s calendar' using errcode = '42501';
  end if;
  return l10._set_occurrence_as(l10._partner_user(p_email), p_meeting_key, p_date, p_time, p_minutes, p_cancelled);
end;
$$;
revoke all on function public.l10_partner_set_meeting_occurrence(text, text, text, date, time, smallint, boolean) from public, anon, authenticated;
grant execute on function public.l10_partner_set_meeting_occurrence(text, text, text, date, time, smallint, boolean) to service_role;

/* ── Calendars apply the overrides ─────────────────────────────────────── */

create or replace function l10._calendar_as(p_user uuid, p_keys text[], p_from date, p_to date)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 62 then
    raise exception 'the range must be 0 to 62 days' using errcode = '22023';
  end if;
  if p_user is null then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'key', m.key,
             'name', m.name,
             'team', m.team,
             'cadence', m.cadence,
             'date', to_char(g.d, 'YYYY-MM-DD'),
             'start_time', to_char(coalesce(o.start_time, m.schedule_time), 'HH24:MI'),
             'minutes', coalesce(o.minutes, m.schedule_minutes),
             'tz', m.schedule_tz,
             'one_off', o.meeting_key is not null)
           order by g.d, coalesce(o.start_time, m.schedule_time) nulls last, m.key)
    from l10.meetings m
    cross join generate_series(p_from, p_to, interval '1 day') as g(d)
    left join l10.meeting_occurrences o on o.meeting_key = m.key and o.on_date = g.d::date
    where m.schedule_weekday is not null
      and extract(dow from g.d) = m.schedule_weekday
      and not coalesce(o.cancelled, false)
      and (p_keys is null or m.key = any (p_keys))
      and app.has_role_for(p_user, l10.role_for(m.key))), '[]'::jsonb);
end;
$$;
revoke all on function l10._calendar_as(uuid, text[], date, date) from public, anon, authenticated, service_role;
