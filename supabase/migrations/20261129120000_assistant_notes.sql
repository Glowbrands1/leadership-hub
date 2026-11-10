-- Notes: a short message one person sends another as a hub notification (the bell), e.g. when they ask the
-- Leadership Assistant to "email Curt about the Lawrence lease". The assistant only DRAFTS the note; nothing is sent
-- until the person presses Send, which calls public.send_note as that person. The assistant has no write path.
--
--   kind 'message'   "Paulyne sent you a note" + the note (plain text, at most 500 characters; other kinds stay 140).
--                    On by default; each person can switch it off in their notification settings.
--   send_note(...)   SECURITY DEFINER, empty search_path. Acts only for auth.uid(). The sender must be able to open the
--                    meeting, and each recipient must too (the note is filed under that meeting, so it is visible only
--                    while the recipient still holds the meeting's role, like every other note). At most 10 recipients
--                    per note and 30 notes per sender per hour. Idempotent per (sender, ref): pressing Send twice,
--                    or again after a reload, never sends a second copy.

alter table app.notifications drop constraint notifications_kind_check;
alter table app.notifications add constraint notifications_kind_check check (kind in
  ('mention','todo_assigned','rock_added','rock_changed','issue_added','issue_solved',
   'recap_saved','ai_suggestion','edited','message','more'));
alter table app.notifications drop constraint notifications_excerpt_check;
alter table app.notifications add constraint notifications_excerpt_check
  check (length(excerpt) <= case when kind = 'message' then 500 else 140 end);

alter table app.notification_prefs drop constraint notification_prefs_kind_check;
alter table app.notification_prefs add constraint notification_prefs_kind_check check (kind in
  ('mention','todo_assigned','rock_added','rock_changed','issue_added','issue_solved',
   'recap_saved','ai_suggestion','edited','message'));

-- Lookup for "already sent" and the per-sender hourly limit.
create index notifications_message_sender_idx on app.notifications (actor_id, created_at) where kind = 'message';

create or replace function app.notification_default(p_kind text)
returns boolean language sql immutable set search_path = ''
as $$ select p_kind in ('mention','todo_assigned','rock_added','rock_changed','issue_solved','recap_saved','ai_suggestion','message','more') $$;

create or replace function public.notification_prefs_get()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_object_agg(k.kind, coalesce(p.enabled, app.notification_default(k.kind)))
  from (values ('mention'), ('todo_assigned'), ('rock_added'), ('rock_changed'), ('issue_added'),
               ('issue_solved'), ('recap_saved'), ('ai_suggestion'), ('edited'), ('message')) as k (kind)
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
                       'recap_saved','ai_suggestion','edited','message') then
    raise exception 'unknown notification kind' using errcode = '22023';
  end if;
  insert into app.notification_prefs (user_id, kind, enabled) values ((select auth.uid()), p_kind, p_enabled)
  on conflict (user_id, kind) do update set enabled = excluded.enabled;
end;
$$;

-- Sends one note to each recipient. Returns one row per distinct recipient with what happened:
--   sent | already_sent (this sender already sent this ref to them) | not_in_meeting | muted (they switched notes off)
--   | self (you cannot note yourself).
-- Errors: 42501 not signed in / sender cannot open the meeting; 22023 bad input; 54000 hourly limit.
create function public.send_note(p_meeting_key text, p_recipients uuid[], p_text text, p_ref text)
returns table (recipient uuid, name text, status text)
language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  body text;
  item text;
  sender text;
  r uuid;
  enabled boolean;
  recent integer;
  inserted integer;
begin
  if me is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  if p_meeting_key is null or not exists (select 1 from l10.meetings m where m.key = p_meeting_key) then
    raise exception 'unknown meeting' using errcode = '22023';
  end if;
  if not app.has_role(l10.role_for(p_meeting_key)) then
    raise exception 'no access to this meeting' using errcode = '42501';
  end if;
  -- Plain text only: no angle brackets or control characters, whitespace collapsed.
  body := btrim(regexp_replace(regexp_replace(regexp_replace(coalesce(p_text, ''), '[<>]', '', 'g'),
                                              '[[:cntrl:]]', ' ', 'g'), '\s+', ' ', 'g'));
  if length(body) = 0 or length(body) > 500 then
    raise exception 'a note is 1 to 500 characters' using errcode = '22023';
  end if;
  if p_ref is null or p_ref !~ '^[A-Za-z0-9_-]{1,60}$' then
    raise exception 'bad note reference' using errcode = '22023';
  end if;
  if p_recipients is null or cardinality(p_recipients) = 0 or cardinality(p_recipients) > 10
     or array_position(p_recipients, null) is not null then
    raise exception 'a note goes to 1 to 10 people' using errcode = '22023';
  end if;
  select count(*) into recent from app.notifications n
   where n.kind = 'message' and n.actor_id = me and n.created_at > now() - interval '1 hour';
  if recent + cardinality(p_recipients) > 30 then
    raise exception 'too many notes this hour; try again later' using errcode = '54000';
  end if;

  -- The sender is part of the key, so two people's notes can never collide.
  item := 'note:' || me::text || ':' || p_ref;
  sender := l10.display_name_of(me);
  for r in select distinct u from unnest(p_recipients) as t (u) loop
    recipient := r;
    name := coalesce(l10.display_name_known(r), 'Someone');
    if r = me then
      status := 'self';
    elsif not l10.user_can_open(r, p_meeting_key) then
      status := 'not_in_meeting';
    elsif exists (select 1 from app.notifications n
                  where n.recipient = r and n.kind = 'message' and n.actor_id = me and n.item_id = item) then
      status := 'already_sent';
    else
      select np.enabled into enabled from app.notification_prefs np where np.user_id = r and np.kind = 'message';
      if not coalesce(enabled, app.notification_default('message')) then
        status := 'muted';
      else
        insert into app.notifications (recipient, kind, meeting_key, item_id, excerpt, actor_id, actor_name)
        values (r, 'message', p_meeting_key, item, body, me, left(sender, 80))
        on conflict do nothing;
        get diagnostics inserted = row_count;
        status := case when inserted = 1 then 'sent' else 'already_sent' end;
      end if;
    end if;
    return next;
  end loop;
end;
$$;

revoke all on function public.send_note(text, uuid[], text, text) from public, anon;
grant execute on function public.send_note(text, uuid[], text, text) to authenticated;
