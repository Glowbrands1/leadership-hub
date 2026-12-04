-- AI TRAINING: a bell for each submission waiting for review (Pau, 3 Dec 2026: "she should get notified too in the
-- leadership hub" — the AI Training reviewer hears of new work the way Ask Sunny's reviewers do).
--
-- Until now every note in app.notifications belonged to an L10 meeting. This adds the first note that does not:
--   kind 'ai_training_submission', meeting_key NULL, item_id = the submission's id, excerpt = the lesson's title,
--   actor = the person who submitted.
-- Who hears it: each person who holds the ai_training_editor role ITSELF (granted by name, see docs/ai-training.md).
-- Hub admins can review too, but are not all notified: only the people named as reviewers. Not the submitter, and not
-- anyone who switched the kind off in Notification settings (on by default).
-- When: a new submission, and a submission its author edits after "changes requested" (it goes back to pending).
-- Who reads it: the recipient, while they still hold ai_training_editor (or hub_admin). The partner API (Ask Sunny / Ask
-- Bubbles, which pass the meeting keys they may show) never returns it: a note with no meeting matches no key.
--
-- ADDITIVE for every existing note: meeting notes keep exactly the rules they had (same role check, same key filter).

alter table app.notifications alter column meeting_key drop not null;
alter table app.notifications drop constraint notifications_kind_check;
alter table app.notifications add constraint notifications_kind_check check (kind in
  ('mention','todo_assigned','rock_added','rock_changed','issue_added','issue_solved',
   'item_added','item_resolved','item_archived','schedule_changed',
   'recap_saved','ai_suggestion','edited','message','more','ai_training_submission'));
-- A meeting note has a meeting; an AI Training note has none.
alter table app.notifications add constraint notifications_meeting_or_training
  check ((meeting_key is null) = (kind = 'ai_training_submission'));

alter table app.notification_prefs drop constraint notification_prefs_kind_check;
alter table app.notification_prefs add constraint notification_prefs_kind_check check (kind in
  ('mention','todo_assigned','rock_added','rock_changed','issue_added','issue_solved',
   'item_added','item_resolved','item_archived','schedule_changed',
   'recap_saved','ai_suggestion','edited','message','ai_training_submission'));

create or replace function app.notification_default(p_kind text)
returns boolean language sql immutable set search_path = ''
as $$ select p_kind in ('mention','todo_assigned','rock_added','rock_changed','issue_added','issue_solved',
                        'item_added','item_resolved','item_archived','schedule_changed',
                        'recap_saved','ai_suggestion','message','more','ai_training_submission') $$;

-- Whether p_user may still read this note: the meeting's role for a meeting note, AI Training editing for the other.
create function app.notification_visible_to(p_user uuid, p_meeting_key text, p_kind text)
returns boolean language sql stable security definer set search_path = '' as $$
  select case when p_meeting_key is null then p_kind = 'ai_training_submission' and app.has_role_for(p_user, 'ai_training_editor')
              else app.has_role_for(p_user, l10.role_for(p_meeting_key)) end
$$;
revoke all on function app.notification_visible_to(uuid, text, text) from public, anon, authenticated;

drop policy "read your own notifications" on app.notifications;
drop policy "mark your own notifications read" on app.notifications;
-- The same rule as app.notification_visible_to, written with the signed-in person's own app.has_role (which the API
-- roles may call) so that no function taking another person's id is opened to them.
create policy "read your own notifications" on app.notifications
  for select to authenticated
  using (recipient = (select auth.uid()) and case when meeting_key is null
           then kind = 'ai_training_submission' and (select app.has_role('ai_training_editor'))
           else app.has_role(l10.role_for(meeting_key)) end);
create policy "mark your own notifications read" on app.notifications
  for update to authenticated
  using (recipient = (select auth.uid()) and case when meeting_key is null
           then kind = 'ai_training_submission' and (select app.has_role('ai_training_editor'))
           else app.has_role(l10.role_for(meeting_key)) end)
  with check (recipient = (select auth.uid()));

-- The list and the count: unchanged for meeting notes; an AI Training note shows only without a key filter (the Hub's own
-- bell), with an empty meeting_key and "AI Training" as its place.
create or replace function l10._notifications_list_as(p_user uuid, p_limit integer, p_unread_only boolean, p_keys text[])
returns table (id uuid, kind text, meeting_key text, meeting_name text, item_id text, excerpt text, actor_id uuid,
               actor_name text, count integer, created_at timestamptz, updated_at timestamptz, read_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select n.id, n.kind, coalesce(n.meeting_key, ''), coalesce(m.name, 'AI Training'), n.item_id, n.excerpt, n.actor_id,
         n.actor_name, n.count, n.created_at, n.updated_at, n.read_at
  from app.notifications n
  left join l10.meetings m on m.key = n.meeting_key
  where p_user is not null
    and n.recipient = p_user
    and app.notification_visible_to(p_user, n.meeting_key, n.kind)
    and (p_keys is null or n.meeting_key = any(p_keys))
    and (n.read_at is null or n.read_at > now() - interval '90 days')
    and (not coalesce(p_unread_only, false) or n.read_at is null)
  order by n.updated_at desc
  limit least(greatest(coalesce(p_limit, 50), 1), 200)
$$;

create or replace function l10._notifications_unread_count_as(p_user uuid, p_keys text[])
returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::integer from app.notifications n
  where p_user is not null and n.recipient = p_user and n.read_at is null
    and app.notification_visible_to(p_user, n.meeting_key, n.kind)
    and (p_keys is null or n.meeting_key = any(p_keys))
$$;

create or replace function public.notification_prefs_get()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_object_agg(k.kind, coalesce(p.enabled, app.notification_default(k.kind)))
  from (values ('mention'), ('todo_assigned'), ('rock_added'), ('rock_changed'), ('issue_added'),
               ('issue_solved'), ('item_added'), ('item_resolved'), ('item_archived'), ('schedule_changed'),
               ('recap_saved'), ('ai_suggestion'), ('edited'), ('message'), ('ai_training_submission')) as k (kind)
  left join app.notification_prefs p on p.user_id = (select auth.uid()) and p.kind = k.kind
  where (select auth.uid()) is not null
$$;

create or replace function public.notification_prefs_set(p_kind text, p_enabled boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  if p_kind is null or p_enabled is null
     or p_kind not in ('mention','todo_assigned','rock_added','rock_changed','issue_added','issue_solved',
                       'item_added','item_resolved','item_archived','schedule_changed',
                       'recap_saved','ai_suggestion','edited','message','ai_training_submission') then
    raise exception 'unknown notification kind' using errcode = '22023';
  end if;
  insert into app.notification_prefs (user_id, kind, enabled) values ((select auth.uid()), p_kind, p_enabled)
  on conflict (user_id, kind) do update set enabled = excluded.enabled;
end;
$$;

-- The recorder: one note per named reviewer. A re-sent submission whose note is still unread folds into it (count + 1).
create function ai_training.notify_submission() returns trigger language plpgsql security definer set search_path = '' as $$
declare lesson text;
begin
  if new.status <> 'pending' or (tg_op = 'UPDATE' and old.status = 'pending') then return new; end if;
  select l.title into lesson from ai_training.lessons l where l.id = new.lesson_id;
  update app.notifications n set count = n.count + 1, updated_at = now(), actor_id = new.user_id,
         actor_name = left(nullif(btrim(new.user_name), ''), 80)
   where n.kind = 'ai_training_submission' and n.item_id = new.id::text and n.read_at is null;
  insert into app.notifications (recipient, kind, meeting_key, item_id, excerpt, actor_id, actor_name)
  select distinct ur.user_id, 'ai_training_submission', null, new.id::text, left(coalesce(lesson, new.title), 140),
         new.user_id, left(nullif(btrim(new.user_name), ''), 80)
  from app.user_roles ur
  join auth.users u on u.id = ur.user_id
  left join app.notification_prefs p on p.user_id = ur.user_id and p.kind = 'ai_training_submission'
  where ur.role = 'ai_training_editor' and (ur.expires_at is null or ur.expires_at > now())
    and u.deleted_at is null and (u.banned_until is null or u.banned_until <= now())
    and ur.user_id is distinct from new.user_id
    and coalesce(p.enabled, app.notification_default('ai_training_submission'))
    and not exists (select 1 from app.notifications n where n.recipient = ur.user_id and n.kind = 'ai_training_submission'
                      and n.item_id = new.id::text and n.read_at is null);
  return new;
end $$;
revoke all on function ai_training.notify_submission() from public, anon, authenticated;

create trigger submissions_notify after insert or update of status on ai_training.submissions
  for each row execute function ai_training.notify_submission();
