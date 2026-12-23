-- AI TRAINING: A TRACK FOR NAMED PEOPLE ONLY (Madeline, 23 Dec 2026: "can you please ensure only me, ... have access to the
-- Claude training in sunny/ bubbles/ leadership hub?").
--
-- A track marked `restricted` is seen by the people in ai_training.track_viewers and by nobody else. Being a hub_admin or
-- an ai_training_editor does not open it: the list is the whole answer. Everyone else is never sent the track, its
-- modules, its lessons or a lesson's text, and cannot submit to it. The Hub Assistant reads through the same functions.
--
-- Changes nothing by itself: every track starts unrestricted and the list starts empty. The list is real people, and this
-- repository is public, so it is filled by hand (docs/ai-training.md, "A track for named people only").
-- The function bodies below are the live ones with the can_see_track checks added.

alter table ai_training.tracks add column restricted boolean not null default false;

create table ai_training.track_viewers (
  track_id uuid not null references ai_training.tracks (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (track_id, user_id)
);
alter table ai_training.track_viewers enable row level security;
revoke all on ai_training.track_viewers from public, anon, authenticated;
grant all on ai_training.track_viewers to service_role;

-- Whether the signed-in person may see a track at all. An unknown track is a no.
create function ai_training.can_see_track(p_track uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from ai_training.tracks t
    where t.id = p_track and (not t.restricted or exists (
      select 1 from ai_training.track_viewers v where v.track_id = t.id and v.user_id = (select auth.uid()))))
$$;
revoke all on function ai_training.can_see_track(uuid) from public, anon, authenticated;

create or replace function public.ai_training_catalog() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare editor boolean;
begin
  perform ai_training.require_read();
  editor := ai_training.can_edit();
  return jsonb_build_object(
    'can_edit', editor,
    'tracks', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'slug', t.slug, 'title', t.title, 'sort_order', t.sort_order) order by t.sort_order, t.title) from ai_training.tracks t where ai_training.can_see_track(t.id)), '[]'::jsonb),
    'modules', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'track_id', m.track_id, 'slug', m.slug, 'title', m.title, 'sort_order', m.sort_order, 'admin_only', m.admin_only) order by m.sort_order, m.title)
      from ai_training.modules m where (editor or not m.admin_only) and ai_training.can_see_track(m.track_id)), '[]'::jsonb),
    'lessons', coalesce((select jsonb_agg(ai_training.lesson_json(l, false) order by l.sort_order, l.title)
      from ai_training.lessons l where (editor or ai_training.lesson_is_public(l.status, l.module_id)) and ai_training.can_see_track(l.track_id)), '[]'::jsonb));
end $$;

create or replace function public.ai_training_lesson(p_track_slug text, p_slug text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare t ai_training.tracks; l ai_training.lessons; m ai_training.modules;
begin
  perform ai_training.require_read();
  select * into t from ai_training.tracks where slug = p_track_slug;
  if not found or not ai_training.can_see_track(t.id) then return null; end if;
  select * into l from ai_training.lessons where track_id = t.id and slug = p_slug;
  if not found then return null; end if;
  if not ai_training.can_edit() and not ai_training.lesson_is_public(l.status, l.module_id) then return null; end if;
  select * into m from ai_training.modules where id = l.module_id;
  return jsonb_build_object(
    'track', jsonb_build_object('id', t.id, 'slug', t.slug, 'title', t.title, 'sort_order', t.sort_order),
    'module', case when m.id is null then null else jsonb_build_object('id', m.id, 'track_id', m.track_id, 'slug', m.slug, 'title', m.title, 'sort_order', m.sort_order, 'admin_only', m.admin_only) end,
    'lesson', ai_training.lesson_json(l, true));
end $$;

create or replace function public.ai_training_lesson_by_id(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare l ai_training.lessons;
begin
  perform ai_training.require_edit();
  select * into l from ai_training.lessons where id = p_id;
  if not found or not ai_training.can_see_track(l.track_id) then return null; end if;
  return ai_training.lesson_json(l, true);
end $$;

create or replace function public.ai_training_submit(p_lesson_id uuid, p_title text, p_body text, p_link_url text, p_files jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare l ai_training.lessons; me uuid := (select auth.uid()); new_id uuid; link text := nullif(btrim(coalesce(p_link_url, '')), ''); fs jsonb;
begin
  perform ai_training.require_read();
  select * into l from ai_training.lessons where id = p_lesson_id;
  if not found or not ai_training.can_see_track(l.track_id) or (not ai_training.can_edit() and not ai_training.lesson_is_public(l.status, l.module_id)) then
    raise exception 'that lesson is not available' using errcode = 'P0002';
  end if;
  fs := ai_training.clean_files(p_files, me);
  perform ai_training.check_response(p_body, link, fs);
  if length(btrim(coalesce(p_title, ''))) > 300 then raise exception 'the title is too long' using errcode = '22023'; end if;
  insert into ai_training.submissions (lesson_id, user_id, user_name, user_email, title, body, link_url, files)
  values (l.id, me, ai_training.name_of(me), coalesce((select email from auth.users where id = me), ''),
          coalesce(nullif(btrim(coalesce(p_title, '')), ''), l.title), btrim(coalesce(p_body, '')), link, fs)
  returning id into new_id;
  return new_id;
end $$;
