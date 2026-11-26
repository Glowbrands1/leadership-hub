-- DRAFT, not applied to any project. Personal reminders on the Calendar ("+ New event"; the owner, 26 Nov 2026: yes to
-- Ask Vicki-style reminders and adding events from the chat). docs/calendar-design.md §5c.
--
-- 1. app.calendar_reminders: one row per reminder, owned by the person who made it. Title (1 to 200 characters), a
--    Central calendar day, an optional Central start time, and who can see it: 'only_me' (the default) or 'my_team'.
--    No table grants to anyone: every read and write goes through the functions below, which act for auth.uid().
-- 2. "My team" in the Hub = the people who share at least one L10 with the owner (hold the same meeting role). The Hub
--    has no reporting lines in its database; the meetings are its teams (Leadership, the DM L10s, the SD L10s), so this
--    is the leaders above and below a person as the Hub knows them. Hub admins are not added to everyone's team.
-- 3. public.calendar_reminder_save(title, date, time, visibility, ref): as the signed-in person. Idempotent per
--    (owner, ref): pressing Save twice on the chat's card, or again after a reload, never makes a second reminder.
--    At most 60 new reminders per person per hour.
--    public.calendar_reminder_delete(id): the owner only; soft delete.
-- 4. public.calendar_my_reminders(from, to): the person's own reminders plus 'my_team' ones from their team, at most
--    62 days. public.calendar_partner_reminders(partner, email, from, to): the same for a partner app's person
--    (service_role only, the person found by email exactly as the L10 partner path does).
-- The assistant never calls any of these: it drafts a card and the person presses Save.

create table app.calendar_reminders (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null references auth.users (id) on delete cascade,
  title       text not null check (length(btrim(title)) between 1 and 200),
  on_date     date not null,
  start_time  time,
  visibility  text not null default 'only_me' check (visibility in ('only_me', 'my_team')),
  ref         text not null check (ref ~ '^[A-Za-z0-9_-]{1,60}$'),
  created_at  timestamptz not null default now(),
  deleted_at  timestamptz,
  unique (owner_id, ref)
);
create index calendar_reminders_owner_date_idx on app.calendar_reminders (owner_id, on_date) where deleted_at is null;
alter table app.calendar_reminders enable row level security;
revoke all on app.calendar_reminders from public, anon, authenticated, service_role;

-- The people who share at least one L10 with p_user (not p_user), by their unexpired meeting roles.
create function app._calendar_team_of(p_user uuid)
returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select distinct other.user_id
  from app.user_roles mine
  join app.user_roles other on other.role = mine.role and other.user_id <> mine.user_id
  where mine.user_id = p_user
    and mine.role like 'meeting\_%'
    and (mine.expires_at is null or mine.expires_at > now())
    and (other.expires_at is null or other.expires_at > now())
$$;
revoke all on function app._calendar_team_of(uuid) from public, anon, authenticated, service_role;

create function app._calendar_reminders_for(p_user uuid, p_from date, p_to date)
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
             'id', r.id,
             'title', r.title,
             'date', to_char(r.on_date, 'YYYY-MM-DD'),
             'start_time', to_char(r.start_time, 'HH24:MI'),
             'visibility', r.visibility,
             'mine', r.owner_id = p_user,
             'owner_name', case when r.owner_id = p_user then null else l10.display_name_known(r.owner_id) end)
           order by r.on_date, r.start_time nulls last, r.created_at)
    from app.calendar_reminders r
    where r.deleted_at is null
      and r.on_date between p_from and p_to
      and (r.owner_id = p_user
           or (r.visibility = 'my_team' and r.owner_id in (select app._calendar_team_of(p_user))))), '[]'::jsonb);
end;
$$;
revoke all on function app._calendar_reminders_for(uuid, date, date) from public, anon, authenticated, service_role;

create function public.calendar_my_reminders(p_from date, p_to date)
returns jsonb
language sql stable security definer set search_path = ''
as $$ select app._calendar_reminders_for((select auth.uid()), p_from, p_to) $$;
revoke all on function public.calendar_my_reminders(date, date) from public, anon;
grant execute on function public.calendar_my_reminders(date, date) to authenticated;

create function public.calendar_partner_reminders(p_partner text, p_email text, p_from date, p_to date)
returns jsonb
language sql stable security definer set search_path = ''
as $$ select app._calendar_reminders_for(l10._partner_user(p_email), p_from, p_to) $$;
revoke all on function public.calendar_partner_reminders(text, text, date, date) from public, anon, authenticated;
grant execute on function public.calendar_partner_reminders(text, text, date, date) to service_role;

create function public.calendar_reminder_save(p_title text, p_date date, p_time time, p_visibility text, p_ref text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  rec app.calendar_reminders;
begin
  if uid is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  if p_title is null or length(btrim(p_title)) not between 1 and 200 then
    raise exception 'the title must be 1 to 200 characters' using errcode = '22023';
  end if;
  if p_date is null or p_date < current_date - 366 or p_date > current_date + 3660 then
    raise exception 'the date must be within ten years' using errcode = '22023';
  end if;
  if coalesce(p_visibility, '') not in ('only_me', 'my_team') then
    raise exception 'visibility must be only_me or my_team' using errcode = '22023';
  end if;
  if p_ref is null or p_ref !~ '^[A-Za-z0-9_-]{1,60}$' then
    raise exception 'invalid ref' using errcode = '22023';
  end if;

  select * into rec from app.calendar_reminders where owner_id = uid and ref = p_ref;
  if found then
    return jsonb_build_object('id', rec.id, 'already', true);
  end if;
  if (select count(*) from app.calendar_reminders where owner_id = uid and created_at > now() - interval '1 hour') >= 60 then
    raise exception 'too many reminders this hour' using errcode = '54000';
  end if;
  insert into app.calendar_reminders (owner_id, title, on_date, start_time, visibility, ref)
  values (uid, btrim(p_title), p_date, p_time, p_visibility, p_ref)
  on conflict (owner_id, ref) do nothing
  returning * into rec;
  if rec.id is null then
    select * into rec from app.calendar_reminders where owner_id = uid and ref = p_ref;
    return jsonb_build_object('id', rec.id, 'already', true);
  end if;
  return jsonb_build_object('id', rec.id, 'already', false);
end;
$$;
revoke all on function public.calendar_reminder_save(text, date, time, text, text) from public, anon;
grant execute on function public.calendar_reminder_save(text, date, time, text, text) to authenticated;

create function public.calendar_reminder_delete(p_id uuid)
returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  update app.calendar_reminders set deleted_at = now()
   where id = p_id and owner_id = (select auth.uid()) and deleted_at is null;
  return found;
end;
$$;
revoke all on function public.calendar_reminder_delete(uuid) from public, anon;
grant execute on function public.calendar_reminder_delete(uuid) to authenticated;
