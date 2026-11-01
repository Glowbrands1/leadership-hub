-- DRAFT, not applied to any project. The notification recorder (phase 1).
--
-- l10.record_changes(meeting, old document, new document, actor) compares two versions of a meeting
-- document and writes notes. l10.record_recap(...) writes the recap note. Both are SECURITY DEFINER with an
-- empty search_path and are NOT callable through the API: only l10_save_meeting and l10_end_meeting (next
-- migration) call them. Each is wrapped so any error inside is logged as a warning and swallowed: a failure
-- here can never fail a save.
--
-- Limits: at most 20 new notes per save; at most 100 new notes per person per hour (the rest fold into one
-- "and N more" note); excerpts are plain text of at most 140 characters.
--
-- Mentions: a token @[Display Name|account-uuid] (produced only by the picker). A mention notifies only when
-- a token for that account is NEW in the item compared with the previous version. Typed names never notify.
-- The excerpt shows the account's own display name, never the text inside the token.

create function l10.user_can_open(p_user uuid, p_key text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from app.user_roles ur
    where ur.user_id = p_user and ur.role in (l10.role_for(p_key), 'hub_admin')
      and (ur.expires_at is null or ur.expires_at > now()))
$$;

-- Plain text, no angle brackets or control characters, at most 140 characters.
create function l10.plain_excerpt(p_text text)
returns text language sql immutable set search_path = ''
as $$
  select left(btrim(regexp_replace(regexp_replace(regexp_replace(coalesce(p_text, ''), '[<>]', '', 'g'),
    '[[:cntrl:]]', ' ', 'g'), '\s+', ' ', 'g')), 140)
$$;

create function l10.display_name_of(p_user uuid)
returns text language plpgsql stable security definer set search_path = ''
as $$
declare n text;
begin
  if to_regclass('app.profiles') is not null then
    execute 'select display_name from app.profiles where user_id = $1' into n using p_user;
  end if;
  if n is null then
    select pn.name into n from app.person_names pn where pn.user_id = p_user order by pn.name limit 1;
  end if;
  return left(coalesce(n, 'Someone'), 80);
end;
$$;

create function l10.person_user(p_name text)
returns uuid language sql stable security definer set search_path = ''
as $$ select pn.user_id from app.person_names pn where pn.name_key = lower(btrim(coalesce(p_name, ''))) $$;

create function l10.doc_items(p_doc jsonb, p_list text)
returns table (id text, item jsonb)
language sql immutable set search_path = ''
as $$
  select e ->> 'id', e
  from jsonb_array_elements(case when jsonb_typeof(p_doc -> p_list) = 'array' then p_doc -> p_list else '[]'::jsonb end)
       with ordinality as t (e, o)
  where jsonb_typeof(e) = 'object' and e ->> 'id' is not null
  order by o limit 2000
$$;

-- The text fields of one item that may hold a mention.
create function l10.item_fields(p_list text, p_item jsonb)
returns text[] language sql immutable set search_path = ''
as $$
  select case p_list
    when 'issues'    then array[p_item ->> 'title', p_item ->> 'notes']
    when 'todos'     then array[p_item ->> 'text']
    when 'headlines' then array[p_item ->> 'text']
    when 'rocks'     then array[p_item ->> 'title', p_item ->> 'notes']
                          || coalesce((select array_agg(m ->> 'text')
                                       from jsonb_array_elements(case when jsonb_typeof(p_item -> 'milestones') = 'array'
                                                                      then p_item -> 'milestones' else '[]'::jsonb end) m
                                       where jsonb_typeof(m) = 'object'), '{}'::text[])
    else '{}'::text[] end
$$;

create function l10.mention_ids(p_text text)
returns setof uuid language sql immutable set search_path = ''
as $$
  select distinct (m[1])::uuid
  from regexp_matches(coalesce(p_text, ''),
    '@\[[^\]|]{1,80}\|([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})\]', 'g') as m
$$;

-- Replaces each token by "@" + the account's own display name.
create function l10.render_mentions(p_text text)
returns text language plpgsql stable security definer set search_path = ''
as $$
declare t text := coalesce(p_text, ''); m text[];
begin
  for m in select regexp_matches(t,
    '(@\[[^\]|]{1,80}\|([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})\])', 'g') loop
    t := replace(t, m[1], '@' || l10.display_name_of(m[2]::uuid));
  end loop;
  return t;
end;
$$;

create function l10.rock_milestone_sig(p_rock jsonb)
returns text language sql immutable set search_path = ''
as $$
  select coalesce(string_agg((m ->> 'id') || ':' || coalesce(m ->> 'done', 'false'), ',' order by m ->> 'id'), '')
  from jsonb_array_elements(case when jsonb_typeof(p_rock -> 'milestones') = 'array' then p_rock -> 'milestones' else '[]'::jsonb end) m
  where jsonb_typeof(m) = 'object'
$$;

create function l10.rock_milestone_count(p_rock jsonb)
returns integer language sql immutable set search_path = ''
as $$
  select count(*)::integer
  from jsonb_array_elements(case when jsonb_typeof(p_rock -> 'milestones') = 'array' then p_rock -> 'milestones' else '[]'::jsonb end) m
  where jsonb_typeof(m) = 'object'
$$;

-- Writes (or updates in place) one note. Returns true only when a NEW row was created.
create function l10.notif_emit(p_recipient uuid, p_kind text, p_key text, p_item text, p_excerpt text,
                               p_actor uuid, p_actor_name text)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare enabled boolean; recent integer; created boolean; ex text;
begin
  select np.enabled into enabled from app.notification_prefs np where np.user_id = p_recipient and np.kind = p_kind;
  if not coalesce(enabled, app.notification_default(p_kind)) then return false; end if;
  ex := l10.plain_excerpt(p_excerpt);
  select count(*) into recent from app.notifications n
   where n.recipient = p_recipient and n.created_at > now() - interval '1 hour';
  if recent >= 100 then
    insert into app.notifications (recipient, kind, meeting_key, item_id, excerpt, actor_id, actor_name)
    values (p_recipient, 'more', p_key, 'overflow', 'and 1 more', p_actor, left(p_actor_name, 80))
    on conflict (recipient, kind, meeting_key, item_id) where read_at is null
    do update set count = app.notifications.count + 1,
                  excerpt = 'and ' || (app.notifications.count + 1) || ' more',
                  updated_at = now();
    return false;
  end if;
  insert into app.notifications (recipient, kind, meeting_key, item_id, excerpt, actor_id, actor_name)
  values (p_recipient, p_kind, p_key, left(coalesce(p_item, ''), 120), ex, p_actor, left(p_actor_name, 80))
  on conflict (recipient, kind, meeting_key, item_id) where read_at is null
  do update set excerpt = excluded.excerpt, count = app.notifications.count + 1, updated_at = now(),
                actor_id = excluded.actor_id, actor_name = excluded.actor_name
  returning (xmax = 0) into created;
  return coalesce(created, false);
end;
$$;

create function l10.record_changes_inner(p_key text, p_old jsonb, p_new jsonb, p_actor uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  nil constant uuid := '00000000-0000-0000-0000-000000000000';
  old_doc jsonb := case when jsonb_typeof(p_old) = 'object' then p_old else '{}'::jsonb end;
  created integer := 0;
  actor_name text := l10.display_name_of(p_actor);
  members uuid[];
  lst text; old_map jsonb;
  rec record; fld text; uid uuid; m uuid;
  old_ids uuid[]; seen uuid[];
  oi jsonb; owner_new text; owner_old text; u uuid; ex text; what text;
begin
  if jsonb_typeof(p_new) <> 'object' or p_new = old_doc then return; end if;
  members := array(select ur.user_id from app.user_roles ur
                   where ur.role = l10.role_for(p_key) and (ur.expires_at is null or ur.expires_at > now())
                     and ur.user_id is distinct from p_actor);

  -- Cost is bounded: an unchanged list is skipped whole, the old items are indexed once per list (no
  -- nested scan), and an item whose JSON is unchanged is skipped before any mention or regex work.
  foreach lst in array array['issues', 'todos', 'rocks', 'headlines'] loop
    if (p_new -> lst) is not distinct from (old_doc -> lst) then continue; end if;
    old_map := coalesce((select jsonb_object_agg(o.id, o.item) from l10.doc_items(old_doc, lst) o), '{}'::jsonb);
  for rec in
    select lst as list, ni.id, ni.item as nitem, old_map -> ni.id as oitem
    from l10.doc_items(p_new, lst) ni
  loop
    oi := rec.oitem;
    if oi is not null and oi = rec.nitem then continue; end if;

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
      -- "Given to someone": a different ACCOUNT than before (an alias of the same person is no change).
      if owner_new <> '' and (oi is null or u is distinct from l10.person_user(owner_old)) then
        if u is not null and u is distinct from p_actor and l10.user_can_open(u, p_key) and created < 20 then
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

    -- 4. Issues: added (off by default) and solved, to the members of this meeting.
    if rec.list = 'issues' then
      what := null;
      if oi is null then what := 'issue_added';
      elsif coalesce(rec.nitem ->> 'resolved', 'false') = 'true' and coalesce(oi ->> 'resolved', 'false') <> 'true' then what := 'issue_solved';
      end if;
      if what is not null then
        foreach m in array members loop
          exit when created >= 20;
          if l10.notif_emit(m, what, p_key, 'issues:' || rec.id,
                            l10.render_mentions(rec.nitem ->> 'title'), p_actor, actor_name) then created := created + 1; end if;
        end loop;
      end if;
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

-- The wrapper save calls: a failure inside is logged and swallowed, never raised.
create function l10.record_changes(p_key text, p_old jsonb, p_new jsonb, p_actor uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  begin
    perform l10.record_changes_inner(p_key, p_old, p_new, p_actor);
  exception when others then
    raise warning 'l10.record_changes failed (%): %', sqlstate, sqlerrm;
  end;
end;
$$;

create function l10.record_recap(p_key text, p_recap uuid, p_rating numeric, p_attendees integer, p_actor uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare m uuid; actor_name text; made integer := 0;
begin
  begin
    actor_name := l10.display_name_of(p_actor);
    for m in select ur.user_id from app.user_roles ur
             where ur.role = l10.role_for(p_key) and (ur.expires_at is null or ur.expires_at > now())
               and ur.user_id is distinct from p_actor loop
      exit when made >= 20;
      if l10.notif_emit(m, 'recap_saved', p_key, p_recap::text,
                        'Recap saved: ' || coalesce(p_attendees, 0) || ' attended'
                          || case when p_rating is null then '' else ', average rating ' || round(p_rating, 1) end,
                        p_actor, actor_name) then made := made + 1; end if;
    end loop;
  exception when others then
    raise warning 'l10.record_recap failed (%): %', sqlstate, sqlerrm;
  end;
end;
$$;

-- Nobody but the function owner (and the definer functions that call these) can run any of them.
revoke all on function l10.user_can_open(uuid, text), l10.plain_excerpt(text), l10.display_name_of(uuid),
  l10.person_user(text), l10.doc_items(jsonb, text), l10.item_fields(text, jsonb), l10.mention_ids(text),
  l10.render_mentions(text), l10.rock_milestone_sig(jsonb), l10.rock_milestone_count(jsonb),
  l10.notif_emit(uuid, text, text, text, text, uuid, text),
  l10.record_changes_inner(text, jsonb, jsonb, uuid), l10.record_changes(text, jsonb, jsonb, uuid),
  l10.record_recap(text, uuid, numeric, integer, uuid)
  from public, anon, authenticated;
