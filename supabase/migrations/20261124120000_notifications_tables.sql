-- DRAFT, not applied to any project. In-app notifications, phase 1: tables only.
-- Design: docs/mentions-notifications-plan.md.
--
--   app.notifications      one row per note per person. A person reads only their own rows (and only while
--                          they still hold the meeting's role) and may change only read_at. Nobody inserts or
--                          deletes through the API: rows are written by the SECURITY DEFINER recorder
--                          (next migration), called from the save and end-meeting paths.
--   app.notification_prefs per-person on/off per kind; a missing row means the default.
--   app.person_names       maps a name written in a meeting ("Maddie") to an account. DRAFT: filled by an
--                          administrator with SQL after Paulyne approves the list; no names are seeded here.

create table app.notifications (
  id          uuid primary key default gen_random_uuid(),
  recipient   uuid not null references auth.users (id) on delete cascade,
  kind        text not null check (kind in
                ('mention','todo_assigned','rock_added','rock_changed','issue_added','issue_solved',
                 'recap_saved','ai_suggestion','edited','more')),
  meeting_key text not null references l10.meetings (key),
  item_id     text not null default '' check (length(item_id) <= 120),
  excerpt     text not null default '' check (length(excerpt) <= 140),
  -- Plain uuid, not a foreign key: a note about someone's change must survive that account being deleted.
  actor_id    uuid,
  actor_name  text check (actor_name is null or length(actor_name) <= 80),
  count       integer not null default 1 check (count >= 1),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  read_at     timestamptz
);

-- "One note per item until read": while unread, the same kind about the same item updates in place.
create unique index notifications_unread_dedupe on app.notifications (recipient, kind, meeting_key, item_id)
  where read_at is null;
create index notifications_recipient_idx on app.notifications (recipient, updated_at desc);
create index notifications_recipient_created_idx on app.notifications (recipient, created_at);

alter table app.notifications enable row level security;
revoke all on app.notifications from public, anon, authenticated;
grant select on app.notifications to authenticated;
grant update (read_at) on app.notifications to authenticated;   -- column grant: nothing else is updatable
grant all on app.notifications to service_role;

-- Own rows only, and only while the person still holds the meeting's role (hub_admin implies it).
create policy "read your own notifications" on app.notifications
  for select to authenticated
  using (recipient = (select auth.uid()) and (select app.has_role(l10.role_for(meeting_key))));
create policy "mark your own notifications read" on app.notifications
  for update to authenticated
  using (recipient = (select auth.uid()) and (select app.has_role(l10.role_for(meeting_key))))
  with check (recipient = (select auth.uid()));
-- No insert or delete policy and no insert/delete grant: the API cannot add or remove notes.

create table app.notification_prefs (
  user_id uuid not null references auth.users (id) on delete cascade,
  kind    text not null check (kind in
            ('mention','todo_assigned','rock_added','rock_changed','issue_added','issue_solved',
             'recap_saved','ai_suggestion','edited')),
  enabled boolean not null,
  primary key (user_id, kind)
);
alter table app.notification_prefs enable row level security;
revoke all on app.notification_prefs from public, anon, authenticated;
grant select on app.notification_prefs to authenticated;
grant all on app.notification_prefs to service_role;
create policy "read your own preferences" on app.notification_prefs
  for select to authenticated using (user_id = (select auth.uid()));
-- Written through public.notification_prefs_set only.

-- Defaults (decision 1): on for mention, to-do assigned, rock added/changed, issue solved, recap saved;
-- off for issue added and the generic "edited". ai_suggestion is on, but nothing produces it yet.
create function app.notification_default(p_kind text)
returns boolean language sql immutable set search_path = ''
as $$ select p_kind in ('mention','todo_assigned','rock_added','rock_changed','issue_solved','recap_saved','ai_suggestion','more') $$;
revoke all on function app.notification_default(text) from public, anon;
grant execute on function app.notification_default(text) to authenticated, service_role;

create table app.person_names (
  user_id    uuid not null references auth.users (id) on delete cascade,
  name       text not null check (length(btrim(name)) between 1 and 80),
  name_key   text generated always as (lower(btrim(name))) stored,
  note       text,
  created_at timestamptz not null default now(),
  unique (name_key)
);
create index person_names_user_idx on app.person_names (user_id);
alter table app.person_names enable row level security;
revoke all on app.person_names from public, anon, authenticated;
grant all on app.person_names to service_role;
-- No policy and no grant for authenticated: only administrators (SQL / service role) and the recorder read it.
