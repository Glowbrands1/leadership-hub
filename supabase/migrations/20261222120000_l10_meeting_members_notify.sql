-- Listed attendees are told, and counted, wherever a meeting's people are listed (follows 20261219120000).
--
-- 20261219120000_l10_meeting_members.sql made a meeting's attendees its role holders AND every account whose name is
-- on its list (l10.meeting_members, through l10.user_is_listed): app.has_role_for lets a listed person open the
-- meeting, and l10._notify_schedule_change tells them of its time changes. Four other readers still listed only the
-- holders of the meeting role in app.user_roles, so a listed attendee without the role opened the meeting but:
--   l10.record_changes_inner   was never told an issue, to-do, rock or headline was added, solved, done or archived;
--   l10.record_recap           was never told a recap was saved;
--   l10._meeting_people_as     was missing from the meeting's people (the @mention and owner pickers, l10_meeting_people
--                              and l10_partner_meeting_people);
--   app._calendar_team_of      was never on a team mate's "my team" reminders, nor they on theirs.
-- Each is re-created here with its latest definition (record_changes_inner: 20261209120000; record_recap:
-- 20261124120100; _meeting_people_as: 20261130120000; _calendar_team_of: 20261213120000), changed only where the
-- people are listed: the role holders UNION the listed accounts (the same rule and the same auth.users scan as
-- l10._notify_schedule_change), so each person appears once. Signatures, SECURITY DEFINER, search_path and grants are
-- unchanged. No role is granted and no table changes.
--
-- Rollback: re-run the four functions from the migrations named above.

-- 1. The recorder, as in 20261209120000_notifications_meeting_activity.sql, with `members` (step 4's recipients) now the
--    meeting's role holders and listed attendees. Steps 1-3 and the cascade are unchanged.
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
  -- The meeting's attendees: its role holders and its listed members, each once, never the person who saved.
  members := array(select x.user_id from (
                     select ur.user_id from app.user_roles ur
                      where ur.role = l10.role_for(p_key) and (ur.expires_at is null or ur.expires_at > now())
                     union
                     select au.id from auth.users au where l10.user_is_listed(au.id, p_key)) x
                   where x.user_id is distinct from p_actor);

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

-- 2. "A recap is saved", as in 20261124120100_notifications_recorder.sql, to the role holders and listed attendees.
create or replace function l10.record_recap(p_key text, p_recap uuid, p_rating numeric, p_attendees integer, p_actor uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare m uuid; actor_name text; made integer := 0;
begin
  begin
    actor_name := l10.display_name_of(p_actor);
    for m in select x.user_id from (
               select ur.user_id from app.user_roles ur
                where ur.role = l10.role_for(p_key) and (ur.expires_at is null or ur.expires_at > now())
               union
               select au.id from auth.users au where l10.user_is_listed(au.id, p_key)) x
             where x.user_id is distinct from p_actor loop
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

revoke all on function l10.record_recap(text, uuid, numeric, integer, uuid) from public, anon, authenticated;

-- 3. A meeting's people, as in 20261130120000_l10_partner_access.sql: the role holders, hub admins and listed attendees.
create or replace function l10._meeting_people_as(p_user uuid, p_meeting_key text)
returns table (id uuid, name text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists (select 1 from l10.meetings where key = p_meeting_key) then
    raise exception 'unknown meeting' using errcode = '22023';
  end if;
  if not app.has_role_for(p_user, l10.role_for(p_meeting_key)) then
    raise exception 'no access to this meeting' using errcode = '42501';
  end if;
  return query
    select p.uid, p.nm
    from (select ur.user_id as uid from app.user_roles ur
          where ur.role in (l10.role_for(p_meeting_key), 'hub_admin')
            and (ur.expires_at is null or ur.expires_at > now())
          union
          select au.id from auth.users au where l10.user_is_listed(au.id, p_meeting_key)) u
    cross join lateral (select u.uid, l10.display_name_known(u.uid) as nm) p
    where p.nm is not null
    order by p.nm, p.uid;
end;
$$;

revoke all on function l10._meeting_people_as(uuid, text) from public, anon, authenticated, service_role;

-- 4. The calendar's "my team", as in 20261213120000_calendar_reminders.sql: the people who share at least one L10 with
--    p_user (not p_user), where sharing now counts listed attendees on either side. The role-to-role match is kept as it
--    was; the second part adds every meeting p_user attends (role or list) and everyone who attends it (role or list).
create or replace function app._calendar_team_of(p_user uuid)
returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select distinct t.user_id from (
    select other.user_id
    from app.user_roles mine
    join app.user_roles other on other.role = mine.role and other.user_id <> mine.user_id
    where mine.user_id = p_user
      and mine.role like 'meeting\_%'
      and (mine.expires_at is null or mine.expires_at > now())
      and (other.expires_at is null or other.expires_at > now())
    union
    select a.user_id
    from l10.meetings m
    cross join lateral (
      select ur.user_id from app.user_roles ur
       where ur.role = l10.role_for(m.key) and (ur.expires_at is null or ur.expires_at > now())
      union
      select au.id from auth.users au where l10.user_is_listed(au.id, m.key)) a
    where (exists (select 1 from app.user_roles r
                    where r.user_id = p_user and r.role = l10.role_for(m.key) and (r.expires_at is null or r.expires_at > now()))
           or l10.user_is_listed(p_user, m.key))
  ) t
  where t.user_id <> p_user
$$;
revoke all on function app._calendar_team_of(uuid) from public, anon, authenticated, service_role;
