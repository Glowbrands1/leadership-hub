-- A quiet bell for hub admins (Paulyne, 14 Dec 2026: "for all admin except paulyne cut the bell down to mentions and
-- to-do adds only, with no termination, IDS or update notices").
--
-- Then, looking at an admin's bell: "for them it should only show mentions". So a hub admin (`hub_admin`) who is not the
-- developer sees only: someone @-mentioned them ('mention'), with the two exceptions asked for the same day: a note a
-- colleague sent them ('message'; "dont hide") and AI Training homework waiting for review ('ai_training_submission',
-- still only for reviewers; "exception is the homework pls"). Everything else (to-dos, issues added or solved, rocks,
-- items, schedule changes, recaps) is left out of the list and of the count. The developer is
-- the holder of `notes_watch_all` (20261224120000; granted to Paulyne's account only), whose bell is unchanged; so is
-- everyone who is not a hub admin.
--
-- Nothing is deleted or stops being recorded: the rows stay in app.notifications, so lifting the rule brings them back.
-- The rule lives in app.notification_visible_to, which the Hub's bell and Ask Sunny / Ask Bubbles' Hub bells all read
-- (l10._notifications_list_as, l10._notifications_unread_count_as). Terminations and every other app-only note never
-- reach the Hub's bell (src/lib/notifications/app-bells.ts takes AI Training homework only from the apps).

-- A hub admin who does not hold notes_watch_all (unexpired roles only).
create or replace function app.quiet_bell(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_user is not null
     and exists (select 1 from app.user_roles ur where ur.user_id = p_user and ur.role = 'hub_admin'
                   and (ur.expires_at is null or ur.expires_at > now()))
     and not exists (select 1 from app.user_roles ur where ur.user_id = p_user and ur.role = 'notes_watch_all'
                       and (ur.expires_at is null or ur.expires_at > now()))
$$;

create or replace function app.notification_visible_to(p_user uuid, p_meeting_key text, p_kind text)
returns boolean language sql stable security definer set search_path = '' as $$
  select case when p_meeting_key is null then p_kind = 'ai_training_submission' and app.has_role_for(p_user, 'ai_training_editor')
              else app.has_role_for(p_user, l10.role_for(p_meeting_key)) end
     and (p_kind in ('mention', 'message', 'ai_training_submission') or not app.quiet_bell(p_user))
$$;

revoke all on function app.notification_visible_to(uuid, text, text) from public, anon, authenticated;
revoke all on function app.quiet_bell(uuid) from public, anon, authenticated;
