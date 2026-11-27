-- A meeting's attendee list is the list its page shows (docs/calendar-design.md §5h).
--
-- The owner, 27 Nov 2026: "there are already attendees there". Each meeting page shows its attendees from
-- src/lib/meetings/config.ts (MEMBERS, with FULL_NAMES), but who could open a meeting, and who was told when its time
-- changed, came only from meeting roles in app.user_roles. The two did not match: the Leadership L10 lists three
-- people and its role had no holders, so they opened it only as admins and nobody was told of its time changes.
--
-- Now a meeting's attendees are its role holders AND every account whose name is on its list:
--   l10.meeting_members      the page's list, by full name (kept equal to config.ts by
--                            src/lib/meetings/meeting-members-sql.test.ts: change both together, in a new migration).
--   l10.user_is_listed       an account's name (l10.display_name_known, or any of its app.person_names) is on the list.
--   app.has_role_for         a meeting role (meeting_<key>) also holds for that meeting's listed members. Every
--                            meeting check goes through it (app.has_role, l10.user_can_open, the RLS policies, the
--                            partner and calendar readers), so opening a meeting follows the list everywhere.
--   l10._notify_schedule_change  tells role holders and listed members with an account, each once, never the changer.
-- No role is granted: app.user_roles is unchanged.

create table l10.meeting_members (
  meeting_key text not null references l10.meetings (key) on delete cascade,
  name        text not null check (length(btrim(name)) between 1 and 80),
  primary key (meeting_key, name)
);
alter table l10.meeting_members enable row level security;
revoke all on l10.meeting_members from public, anon, authenticated;
grant all on l10.meeting_members to service_role;

insert into l10.meeting_members (meeting_key, name)
select v.k, v.n from (values
  ('leadership', 'Curt Bowen'),
  ('leadership', 'Marissa Lempka'),
  ('leadership', 'Madeline Patterson'),
  ('stc-dm', 'Sarah Cotton'),
  ('stc-dm', 'Shelley Harrison'),
  ('stc-dm', 'Rachael Dugan'),
  ('bcs-dm', 'Curt Bowen'),
  ('bcs-dm', 'Marissa Lempka'),
  ('bcs-dm', 'Madeline Patterson'),
  ('bcs-dm', 'Colene Schildt'),
  ('bcs-dm', 'DJ Wade'),
  ('bcs-dm', 'Amber Krueger'),
  ('bcs-dm', 'Crystal Robinson'),
  ('bcs-gm', 'Curt Bowen'),
  ('bcs-gm', 'Marissa Lempka'),
  ('bcs-gm', 'Madeline Patterson'),
  ('bcs-gm', 'Colene Schildt'),
  ('bcs-gm', 'DJ Wade'),
  ('bcs-gm', 'Amber Krueger'),
  ('bcs-gm', 'Crystal Robinson'),
  ('bcs-gm', 'Andrea Roe'),
  ('bcs-gm', 'Isabelle Nelson'),
  ('bcs-gm', 'Erika Smith'),
  ('bcs-gm', 'Jordan Bolte'),
  ('bcs-gm', 'Aliza Bourne'),
  ('bcs-gm', 'Ella Johnson'),
  ('bcs-gm', 'Jessa McTighe'),
  ('maintenance', 'Curt Bowen'),
  ('maintenance', 'Marissa Lempka'),
  ('maintenance', 'Madeline Patterson'),
  ('maintenance', 'Jon'),
  ('maintenance', 'Caden'),
  ('stc-sd-one', 'Rachael Dugan'),
  ('stc-sd-one', 'Kivryn Belville'),
  ('stc-sd-one', 'Sydney Young'),
  ('stc-sd-one', 'Brandi Algya'),
  ('stc-sd-one', 'Kateryna Wiggam'),
  ('stc-sd-one', 'Taylor Garcia'),
  ('stc-sd-one', 'Machelle Jewett'),
  ('stc-sd-one', 'Kammala Ruckle'),
  ('stc-sd-one', 'Allison Brandt'),
  ('stc-sd-two', 'Sarah Cotton'),
  ('stc-sd-two', 'Savana Sonier'),
  ('stc-sd-two', 'Courtnee Bond'),
  ('stc-sd-two', 'Erin Nelson'),
  ('stc-sd-two', 'Kristin Foltz'),
  ('stc-sd-two', 'Kailey Sejkora'),
  ('stc-sd-two', 'Kylie Burt'),
  ('stc-sd-two', 'Aundasey Wilson'),
  ('stc-sd-two', 'Carly Dolt'),
  ('stc-sd-two', 'Grace Heusinkvelt'),
  ('stc-sd-three', 'Shelley Harrison'),
  ('stc-sd-three', 'Veronica Farris'),
  ('stc-sd-three', 'Kaitlyn Mazzei')
) as v(k, n)
where exists (select 1 from l10.meetings m where m.key = v.k);

-- True when p_user's name is on that meeting's list.
create function l10.user_is_listed(p_user uuid, p_key text)
returns boolean language plpgsql stable security definer set search_path = ''
as $$
declare shown text;
begin
  if p_user is null or p_key is null then return false; end if;
  shown := lower(btrim(coalesce(l10.display_name_known(p_user), '')));
  return exists (
    select 1 from l10.meeting_members mm
    where mm.meeting_key = p_key
      and (lower(btrim(mm.name)) = shown
           or exists (select 1 from app.person_names pn where pn.user_id = p_user and pn.name_key = lower(btrim(mm.name)))));
end;
$$;
revoke all on function l10.user_is_listed(uuid, text) from public, anon, authenticated, service_role;

create or replace function app.has_role_for(p_user uuid, wanted text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare k text;
begin
  if p_user is null then return false; end if;
  if exists (
    select 1 from app.user_roles ur
    where ur.user_id = p_user
      and ur.role in (wanted, 'hub_admin')
      and (ur.expires_at is null or ur.expires_at > now())) then
    return true;
  end if;
  -- A meeting role also holds for the meeting's listed attendees.
  select m.key into k from l10.meetings m where l10.role_for(m.key) = wanted;
  return k is not null and l10.user_is_listed(p_user, k);
end;
$$;
revoke all on function app.has_role_for(uuid, text) from public, anon, authenticated, service_role;

create or replace function l10._notify_schedule_change(p_key text, p_item text, p_excerpt text, p_actor uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare r record; actor_name text := l10.display_name_of(p_actor);
begin
  for r in
    select x.user_id from (
      select ur.user_id from app.user_roles ur
       where ur.role = l10.role_for(p_key) and (ur.expires_at is null or ur.expires_at > now())
      union
      select u.id from auth.users u where l10.user_is_listed(u.id, p_key)) x
    where x.user_id is distinct from p_actor
  loop
    perform l10.notif_emit(r.user_id, 'schedule_changed', p_key, p_item, left(p_excerpt, 140), p_actor, actor_name);
  end loop;
end;
$$;
revoke all on function l10._notify_schedule_change(text, text, text, uuid) from public, anon, authenticated, service_role;
