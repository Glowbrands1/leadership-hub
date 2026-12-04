-- DRAFT, not applied to any project. Do not apply without Pau's explicit yes.
-- Do not change anyone's roles or rows. This only narrows what two groups can read.
--
-- Pau's approved access:
--   Group A, role salon_viewer only (for example Kim Keller, Tiffany Adkins):
--     Salon Details, Leases, AI Training. No L10 names.
--   Group B, roles salon_viewer and meeting_maintenance (for example Cory Frasier,
--     Jon Baumgartner, Caden Bowen, Matt Skaggs):
--     the Maintenance L10 only, plus Salon Details, Leases, AI Training.
--   Admins (hub_admin) and leadership (any other role, including another meeting_*)
--     keep the access they have now: every L10 name on the calendar, the team's
--     assistant question log, and the full Hub display-name directory.
--
-- A person is "limited" when every active role is salon_viewer or meeting_maintenance
-- and salon_viewer is one of them. A meetings-only person (no salon_viewer) is not limited.
--
-- 1. Calendar. l10._calendar_as (20261226120000) returns every L10's name, day and time
--    to anyone, and marks attending. Limited people now receive only the rows they attend.
--    Group A attends none, so the list is empty. Group B attends Maintenance only.
--    Ask Sunny and Ask Bubbles use the same function; a limited Hub account there is
--    narrowed the same way. Everyone else is unchanged, including the name-only rows
--    leadership sees for meetings they do not attend.
-- 2. Assistant question log. The old policy let any active role read every question.
--    Limited people now read only their own. Admins and leadership still read the team's.
-- 3. Display names. app.profiles and public.hub_display_names() returned every Hub name
--    to any salon_viewer. Limited people now get their own name and the people who share
--    a meeting they can open (the Maintenance roster for Group B; nobody else for Group A).
--    Admins and leadership who can read Salon Details still get the full directory.

/* ── Who is limited ────────────────────────────────────────────────────── */

create function app.hub_scope_is_limited(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_user is not null
    and exists (
      select 1 from app.user_roles ur
      where ur.user_id = p_user
        and ur.role = 'salon_viewer'
        and (ur.expires_at is null or ur.expires_at > now())
    )
    and not exists (
      select 1 from app.user_roles ur
      where ur.user_id = p_user
        and (ur.expires_at is null or ur.expires_at > now())
        and ur.role not in ('salon_viewer', 'meeting_maintenance')
    )
$$;

-- True when p_other holds the role, or is listed on, a meeting p_viewer can open.
-- Hub admins are not included just because they can open every meeting.
create function app.profile_shares_meeting(p_viewer uuid, p_other uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_viewer is not null and p_other is not null and p_viewer <> p_other and exists (
    select 1 from l10.meetings m
    where app.has_role_for(p_viewer, l10.role_for(m.key))
      and (
        exists (
          select 1 from app.user_roles ur
          where ur.user_id = p_other
            and ur.role = l10.role_for(m.key)
            and (ur.expires_at is null or ur.expires_at > now())
        )
        or l10.user_is_listed(p_other, m.key)
      )
  )
$$;

revoke all on function app.hub_scope_is_limited(uuid), app.profile_shares_meeting(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function app.hub_scope_is_limited(uuid), app.profile_shares_meeting(uuid, uuid) to authenticated;

/* ── 1. Calendar: limited people see only L10s they attend ─────────────── */

create or replace function l10._calendar_as(p_user uuid, p_keys text[], p_from date, p_to date)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 62 then
    raise exception 'the range must be 0 to 62 days' using errcode = '22023';
  end if;
  return coalesce((
    select jsonb_agg(
             case when x.attending then jsonb_build_object(
               'key', x.key, 'name', x.name, 'team', x.team, 'cadence', x.cadence, 'date', x.d, 'start_time', x.t,
               'minutes', x.minutes, 'tz', x.tz, 'one_off', x.one_off, 'attending', true)
             else jsonb_build_object(
               'key', x.key, 'name', x.name, 'date', x.d, 'start_time', x.t,
               'minutes', x.minutes, 'tz', x.tz, 'one_off', x.one_off, 'attending', false)
             end
           order by x.d, x.t nulls last, x.key)
    from (
      select m.key, m.name, m.team, m.cadence, m.schedule_tz as tz,
             to_char(g.d, 'YYYY-MM-DD') as d,
             to_char(coalesce(o.start_time, m.schedule_time), 'HH24:MI') as t,
             coalesce(o.minutes, m.schedule_minutes) as minutes,
             o.meeting_key is not null as one_off,
             (p_user is not null and app.has_role_for(p_user, l10.role_for(m.key))) as attending
      from l10.meetings m
      cross join generate_series(p_from, p_to, interval '1 day') as g(d)
      left join l10.meeting_occurrences o on o.meeting_key = m.key and o.on_date = g.d::date
      where l10._on_schedule(m.schedule_weekday, m.schedule_every_weeks, m.schedule_first_date, g.d::date)
        and not coalesce(o.cancelled, false)
        and (p_keys is null or m.key = any (p_keys))
      union all
      select m.key, m.name, m.team, m.cadence, m.schedule_tz,
             to_char(o.on_date, 'YYYY-MM-DD'),
             to_char(coalesce(o.start_time, m.schedule_time), 'HH24:MI'),
             coalesce(o.minutes, m.schedule_minutes),
             true,
             (p_user is not null and app.has_role_for(p_user, l10.role_for(m.key)))
      from l10.meeting_occurrences o
      join l10.meetings m on m.key = o.meeting_key
      where o.on_date between p_from and p_to
        and not o.cancelled
        and not l10._on_schedule(m.schedule_weekday, m.schedule_every_weeks, m.schedule_first_date, o.on_date)
        and (p_keys is null or m.key = any (p_keys))) x
    where not app.hub_scope_is_limited(p_user) or x.attending), '[]'::jsonb);
end;
$$;
revoke all on function l10._calendar_as(uuid, text[], date, date) from public, anon, authenticated, service_role;

/* ── 2. Assistant question log: limited people read only their own ─────── */

drop policy if exists "hub members read the assistant question log" on app.assistant_questions;
create policy "hub members read the assistant question log" on app.assistant_questions
  for select to authenticated using (
    exists (
      select 1 from app.user_roles ur
      where ur.user_id = (select auth.uid())
        and (ur.expires_at is null or ur.expires_at > now())
    )
    and (
      user_id = (select auth.uid())
      or not (select app.hub_scope_is_limited((select auth.uid())))
    )
  );

/* ── 3. Display names: limited people see meeting-mates, not the directory */

drop policy if exists "salon viewers can read display names" on app.profiles;
create policy "salon viewers can read display names" on app.profiles
  for select to authenticated using (
    case
      when (select app.hub_scope_is_limited((select auth.uid()))) then
        user_id = (select auth.uid())
        or (select app.profile_shares_meeting((select auth.uid()), user_id))
      else
        (select app.has_role('salon_viewer'))
    end
  );

create or replace function public.hub_display_names()
returns json
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if not (select app.has_role('salon_viewer')) then
    raise exception 'Not authorized to read Salon Details' using errcode = '42501';
  end if;
  return coalesce((
    select json_object_agg(p.user_id, p.display_name)
    from app.profiles p
    where not (select app.hub_scope_is_limited((select auth.uid())))
       or p.user_id = (select auth.uid())
       or (select app.profile_shares_meeting((select auth.uid()), p.user_id))
  ), '{}'::json);
end;
$$;
revoke all on function public.hub_display_names() from public, anon;
grant execute on function public.hub_display_names() to authenticated;
