-- DRAFT, not applied to any project. Notes from a partner app (Ask Sunny's DM L10 assistant), exactly as in the Hub.
--
-- One body: public.send_note's body (20261129120000_assistant_notes.sql) moves into l10._send_note_as(user, ...), which
-- nobody may call directly. public.send_note keeps its signature and behaviour and becomes a thin wrapper passing
-- auth.uid(). public.l10_partner_send_note passes the Hub user found from the partner's email, through
-- l10._partner_user_for, so the partner allowlist applies (ask-sunny: stc-dm only) and only accounts that can sign in
-- and hold the meeting's role may send. Everything else is the same code: 1 to 500 characters of plain text, 1 to 10
-- recipients, only people who can open the meeting, the per-sender reference (Send twice sends once), the recipient's
-- "message" preference, and at most 30 notes an hour per sender (54000).

create function l10._send_note_as(p_user uuid, p_meeting_key text, p_recipients uuid[], p_text text, p_ref text)
returns table (recipient uuid, name text, status text)
language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := p_user;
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
  if not app.has_role_for(me, l10.role_for(p_meeting_key)) then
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

revoke all on function l10._send_note_as(uuid, text, uuid[], text, text) from public, anon, authenticated, service_role;

create or replace function public.send_note(p_meeting_key text, p_recipients uuid[], p_text text, p_ref text)
returns table (recipient uuid, name text, status text)
language sql security definer set search_path = ''
as $$ select * from l10._send_note_as((select auth.uid()), p_meeting_key, p_recipients, p_text, p_ref) $$;

create function public.l10_partner_send_note(p_partner text, p_email text, p_meeting_key text, p_recipients uuid[], p_text text, p_ref text)
returns table (recipient uuid, name text, status text)
language sql security definer set search_path = ''
as $$
  select * from l10._send_note_as(l10._partner_user_for(p_partner, p_email, p_meeting_key), p_meeting_key, p_recipients, p_text, p_ref)
$$;

revoke all on function public.l10_partner_send_note(text, text, text, uuid[], text, text) from public, anon, authenticated;
grant execute on function public.l10_partner_send_note(text, text, text, uuid[], text, text) to service_role;
