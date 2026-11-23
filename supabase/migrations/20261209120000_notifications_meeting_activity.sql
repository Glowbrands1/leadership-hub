-- Meeting activity notes for every attendee (Paulyne, 23 Nov 2026: "can we get notifications for all people attendees
-- when someone resolve or add or archived something in the meeting they are attendees in").
--
-- "Attendees" are the people who hold the meeting's role (the same list that already gets "an issue is solved" and
-- "a recap is saved"). The person who made the change is never notified. What now reaches every attendee:
--
--   issue_added     an issue is added                                   (was off by default; now on)
--   issue_solved    an issue is solved                                  (unchanged)
--   item_added      a to-do, rock or headline is added                  NEW, on by default
--   item_resolved   a to-do is ticked done, or a rock is marked done    NEW, on by default
--   item_archived   a rock is archived                                  NEW, on by default
--
-- Each kind has its own switch on the notification settings page. A person who turned issue_added off keeps it off
-- (a saved preference wins over the default). The owner of a new to-do or rock already gets "gave you a to-do" /
-- "added a rock for you", so they do not get a second "added" note about the same item. Notes about one item fold
-- into one unread note as before (item id = '<list>:<id>'), and the existing caps still hold: at most 20 new notes
-- per save, 100 per person per hour (the rest fold into "and N more").

alter table app.notifications drop constraint notifications_kind_check;
alter table app.notifications add constraint notifications_kind_check check (kind in
  ('mention','todo_assigned','rock_added','rock_changed','issue_added','issue_solved',
   'item_added','item_resolved','item_archived',
   'recap_saved','ai_suggestion','edited','message','more'));

alter table app.notification_prefs drop constraint notification_prefs_kind_check;
alter table app.notification_prefs add constraint notification_prefs_kind_check check (kind in
  ('mention','todo_assigned','rock_added','rock_changed','issue_added','issue_solved',
   'item_added','item_resolved','item_archived',
   'recap_saved','ai_suggestion','edited','message'));

create or replace function app.notification_default(p_kind text)
returns boolean language sql immutable set search_path = ''
as $$ select p_kind in ('mention','todo_assigned','rock_added','rock_changed','issue_added','issue_solved',
                        'item_added','item_resolved','item_archived',
                        'recap_saved','ai_suggestion','message','more') $$;

create or replace function public.notification_prefs_get()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_object_agg(k.kind, coalesce(p.enabled, app.notification_default(k.kind)))
  from (values ('mention'), ('todo_assigned'), ('rock_added'), ('rock_changed'), ('issue_added'),
               ('issue_solved'), ('item_added'), ('item_resolved'), ('item_archived'),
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
                       'item_added','item_resolved','item_archived',
                       'recap_saved','ai_suggestion','edited','message') then
    raise exception 'unknown notification kind' using errcode = '22023';
  end if;
  insert into app.notification_prefs (user_id, kind, enabled) values ((select auth.uid()), p_kind, p_enabled)
  on conflict (user_id, kind) do update set enabled = excluded.enabled;
end;
$$;

-- The recorder, as in 20261124120100_notifications_recorder.sql, with step 4 extended to every list. Steps 1-3 and
-- the cascade are unchanged.
create or replace function l10.record_changes_inner(p_key text, p_old jsonb, p_new jsonb, p_actor uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  old_doc jsonb := case when jsonb_typeof(p_old) = 'object' then p_old else '{}'::jsonb end;
  created integer := 0;
  actor_name text := l10.display_name_of(p_actor);
  members uuid[];
  lst text; old_map jsonb;
  rec record; fld text; uid uuid; m uuid;
  old_ids uuid[]; seen uuid[];
  oi jsonb; owner_new text; owner_old text; u uuid; what text; ex text;
  owner_noted uuid;   -- the owner who just got todo_assigned / rock_added about this item (no second "added" note)
begin
  if jsonb_typeof(p_new) <> 'object' or p_new = old_doc then return; end if;
  members := array(select ur.user_id from app.user_roles ur
                   where ur.role = l10.role_for(p_key) and (ur.expires_at is null or ur.expires_at > now())
                     and ur.user_id is distinct from p_actor);

  foreach lst in array array['issues', 'todos', 'rocks', 'headlines'] loop
    if (p_new -> lst) is not distinct from (old_doc -> lst) then continue; end if;
    old_map := coalesce((select jsonb_object_agg(o.id, o.item) from l10.doc_items(old_doc, lst) o), '{}'::jsonb);
  for rec in
    select lst as list, ni.id, ni.item as nitem, old_map -> ni.id as oitem
    from l10.doc_items(p_new, lst) ni
  loop
    oi := rec.oitem;
    if oi is not null and oi = rec.nitem then continue; end if;
    owner_noted := null;

    -- 1. Mentions: tokens that are new in this item.
    old_ids := case when oi is null then '{}'::uuid[]
                    else array(select l10.mention_ids(f) from unnest(l10.item_fields(rec.list, oi)) f) end;
    seen := '{}'::uuid[];
    foreach fld in array l10.item_fields(rec.list, rec.nitem) loop
      for uid in select l10.mention_ids(fld) loop
        if uid is distinct from p_actor and not (uid = any(old_ids)) and not (uid = any(seen))
           and l10.user_can_open(uid, p_key) and created < 20 then
          seen := seen || uid;
          if l10.notif_emit(uid, 'mention', p_key, rec.list || ':' || rec.id,
                            l10.render_mentions(fld), p_actor, actor_name) then created := created + 1; end if;
        end if;
      end loop;
    end loop;

    -- 2. To-dos given to someone.
    if rec.list = 'todos' and coalesce(rec.nitem ->> 'done', 'false') <> 'true' then
      owner_new := lower(btrim(coalesce(rec.nitem ->> 'owner', '')));
      owner_old := case when oi is null then null else lower(btrim(coalesce(oi ->> 'owner', ''))) end;
      u := l10.person_user(owner_new);
      if owner_new <> '' and (oi is null or u is distinct from l10.person_user(owner_old)) then
        if u is not null and u is distinct from p_actor and l10.user_can_open(u, p_key) and created < 20 then
          owner_noted := u;
          if l10.notif_emit(u, 'todo_assigned', p_key, 'todos:' || rec.id,
                            l10.render_mentions(rec.nitem ->> 'text'), p_actor, actor_name) then created := created + 1; end if;
        end if;
      end if;
    end if;

    -- 3. Rocks: added for someone, status change, milestone change.
    if rec.list = 'rocks' and coalesce(rec.nitem ->> 'archived', 'false') <> 'true' then
      owner_new := lower(btrim(coalesce(rec.nitem ->> 'owner', '')));
      owner_old := case when oi is null then null else lower(btrim(coalesce(oi ->> 'owner', ''))) end;
      u := l10.person_user(owner_new);
      if u is not null and u is distinct from p_actor and l10.user_can_open(u, p_key) and created < 20 then
        if oi is null or u is distinct from l10.person_user(owner_old) then
          owner_noted := u;
          if l10.notif_emit(u, 'rock_added', p_key, 'rocks:' || rec.id,
                            'New rock: ' || coalesce(rec.nitem ->> 'title', ''), p_actor, actor_name) then created := created + 1; end if;
        else
          what := null;
          if (rec.nitem ->> 'status') is distinct from (oi ->> 'status') then
            what := 'status is now ' || coalesce(rec.nitem ->> 'status', 'unset');
          elsif l10.rock_milestone_sig(rec.nitem) <> l10.rock_milestone_sig(oi) then
            what := case when l10.rock_milestone_count(rec.nitem) > l10.rock_milestone_count(oi) then 'milestone added'
                         when l10.rock_milestone_count(rec.nitem) < l10.rock_milestone_count(oi) then 'milestone removed'
                         else 'milestone ticked or unticked' end;
          end if;
          if what is not null then
            if l10.notif_emit(u, 'rock_changed', p_key, 'rocks:' || rec.id,
                              coalesce(rec.nitem ->> 'title', '') || ': ' || what, p_actor, actor_name) then created := created + 1; end if;
          end if;
        end if;
      end if;
    end if;

    -- 4. Activity, to every attendee of this meeting: added, resolved (solved / done), archived.
    what := null; ex := null;
    if rec.list = 'issues' then
      ex := l10.render_mentions(rec.nitem ->> 'title');
      if oi is null then what := 'issue_added';
      elsif coalesce(rec.nitem ->> 'resolved', 'false') = 'true' and coalesce(oi ->> 'resolved', 'false') <> 'true' then what := 'issue_solved';
      end if;
    elsif rec.list = 'todos' then
      ex := 'To-do: ' || l10.render_mentions(rec.nitem ->> 'text');
      if coalesce(rec.nitem ->> 'done', 'false') = 'true' then
        if oi is not null and coalesce(oi ->> 'done', 'false') <> 'true' then what := 'item_resolved'; end if;
      elsif oi is null then what := 'item_added';
      end if;
    elsif rec.list = 'rocks' then
      ex := 'Rock: ' || l10.render_mentions(rec.nitem ->> 'title');
      if coalesce(rec.nitem ->> 'archived', 'false') = 'true' then
        if oi is not null and coalesce(oi ->> 'archived', 'false') <> 'true' then what := 'item_archived'; end if;
      elsif oi is null then what := 'item_added';
      elsif rec.nitem ->> 'status' = 'done' and (oi ->> 'status') is distinct from 'done' then what := 'item_resolved';
      end if;
    elsif rec.list = 'headlines' then
      ex := 'Headline: ' || l10.render_mentions(rec.nitem ->> 'text');
      if oi is null then what := 'item_added'; end if;
    end if;
    if what is not null then
      foreach m in array members loop
        exit when created >= 20;
        continue when what = 'item_added' and m = owner_noted;
        if l10.notif_emit(m, what, p_key, rec.list || ':' || rec.id, ex, p_actor, actor_name) then created := created + 1; end if;
      end loop;
    end if;
  end loop;
  end loop;

  -- The cascade message (a single text field).
  old_ids := array(select l10.mention_ids(old_doc ->> 'cascade'));
  for uid in select l10.mention_ids(p_new ->> 'cascade') loop
    if uid is distinct from p_actor and not (uid = any(old_ids)) and l10.user_can_open(uid, p_key) and created < 20 then
      if l10.notif_emit(uid, 'mention', p_key, 'cascade', l10.render_mentions(p_new ->> 'cascade'), p_actor, actor_name) then
        created := created + 1; end if;
    end if;
  end loop;
end;
$$;

revoke all on function l10.record_changes_inner(text, jsonb, jsonb, uuid) from public, anon, authenticated;
