-- Only the developer hears every meeting; other hub admins hear only the meetings they attend (the owner, 28 Nov 2026:
-- "it's just for me. So for the hub people, they should only get notified when they're attendees. But for me, I am
-- the developer. I need to see notifications from everyone, from all meetings").
--
-- Replaces 20261223120000_l10_admins_hear_every_meeting, which sent every meeting's notes to EVERY hub admin. Now:
--
--   * a new role, notes_watch_all ("hears every meeting's activity"), granted with SQL to whoever should watch (the
--     developer). It grants no access: app.has_role / has_role_for only ever accept the named role or hub_admin, it
--     does not start with meeting_ (so it is not a meetings-only role in src/lib/hub-auth.ts nor a "my team" role in
--     app._calendar_team_of), and a watcher is told only of a meeting they can already open (app.has_role_for).
--   * l10.record_changes_inner (issue added / solved; to-do, rock or headline added, done or archived) and
--     l10.record_recap ("a recap is saved") tell the attendees, as before 20261223120000, and every watcher.
--   * hub admins who are not watchers are back to attendee-only.
--
-- Unchanged: never the person who acted, each person once, preferences, folding, caps (watchers come after the
-- attendees, so the 20-per-save cap never crowds out an attendee). A time change stays attendee-only. Signatures,
-- SECURITY DEFINER, search_path and grants are unchanged.
--
-- Rollback: re-run both functions from 20261222120000_l10_meeting_members_notify.sql (attendees only), then
-- delete from app.user_roles where role = 'notes_watch_all'; delete from app.roles where role = 'notes_watch_all';

insert into app.roles (role, description) values
  ('notes_watch_all', 'Hears every meeting''s activity and recaps, attendee or not (meetings they can open). Grants no access.')
on conflict (role) do nothing;

-- 1. Activity notes.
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
  -- Then whoever holds notes_watch_all and can open this meeting, if not already an attendee, AFTER the attendees, so
  -- the 20-notes-per-save cap never crowds an attendee out for a watcher.
  members := members || array(select w.user_id from app.user_roles w
                               where w.role = 'notes_watch_all' and (w.expires_at is null or w.expires_at > now())
                                 and app.has_role_for(w.user_id, l10.role_for(p_key))
                                 and w.user_id is distinct from p_actor and not (w.user_id = any(members)));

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

    -- 4. Activity, to every attendee of this meeting and every watcher: added, resolved (solved / done), archived.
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

-- 2. "A recap is saved".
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
               select au.id from auth.users au where l10.user_is_listed(au.id, p_key)
               union
               select w.user_id from app.user_roles w
                where w.role = 'notes_watch_all' and (w.expires_at is null or w.expires_at > now())
                  and app.has_role_for(w.user_id, l10.role_for(p_key))) x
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
