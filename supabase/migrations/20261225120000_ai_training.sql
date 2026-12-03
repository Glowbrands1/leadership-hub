-- Applied to the Hub's project on 3 Dec 2026, with the owner's yes ("pls make it live"); see docs/ai-training.md.
--
-- AI TRAINING in the Leadership Hub: the JBA AI Training program (tracks of short lessons, each ending with an
-- assignment people submit and a reviewer approves), the Hub's OWN copy. Ask Sunny and Ask Bubbles each keep theirs;
-- an editor there can tick "Also publish to Leadership Hub" and the rows arrive here with the same ids
-- (public.ai_training_sync_receive, called only by the Hub's server with the service key after it checked the
-- shared sync key). Submissions never cross apps: a Hub submission is reviewed in the Hub.
--
-- Who may do what (checked HERE, not in the app):
--   read      anyone signed in with an active Hub role (every Hub user, meetings-only managers included):
--             published lessons outside archive (admin-only) modules, the program's pages, their own submissions
--   edit      ai_training_editor (and hub_admin, which implies every role): drafts, the archive, saving lessons,
--             modules, tracks and pages, and reviewing everybody's submissions
--   publish   from Ask Sunny / Ask Bubbles: the service role only, for an editor found here by email
--
-- ADDITIVE ONLY. A new schema and role; nothing existing is read, rewritten or dropped. No role is granted, and no
-- lessons are written: the program starts empty until an editor publishes to it.
--
-- Direct table access is closed (RLS on, no policies, no grants to anon/authenticated). Everything goes through the
-- functions below. Error codes: 42501 no access, 22023 invalid input, P0002 not found, 23505 name/web address taken.

insert into app.roles (role, description) values
  ('ai_training_editor', 'Edits AI Training lessons and reviews submissions.')
on conflict (role) do nothing;

create schema ai_training;
revoke all on schema ai_training from public;
grant usage on schema ai_training to service_role;

create table ai_training.tracks (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{0,80}$'),
  title text not null check (length(btrim(title)) between 1 and 200),
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table ai_training.modules (
  id uuid primary key default gen_random_uuid(),
  track_id uuid not null references ai_training.tracks (id) on delete cascade,
  slug text not null check (length(slug) between 1 and 300),
  title text not null check (length(btrim(title)) between 1 and 300),
  sort_order integer not null default 0,
  -- An archive module: editors only.
  admin_only boolean not null default false,
  created_at timestamptz not null default now(),
  unique (track_id, slug)
);

create table ai_training.lessons (
  id uuid primary key default gen_random_uuid(),
  track_id uuid not null references ai_training.tracks (id) on delete cascade,
  module_id uuid references ai_training.modules (id) on delete set null,
  slug text not null check (slug ~ '^[a-z0-9][a-z0-9-]{0,160}$'),
  title text not null check (length(btrim(title)) between 1 and 300),
  summary text check (summary is null or length(summary) <= 2000),
  body_md text not null default '' check (length(body_md) <= 500000),
  week_number integer,
  sort_order integer not null default 0,
  status text not null default 'draft' check (status in ('draft', 'published')),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (track_id, slug)
);
create index lessons_track_idx on ai_training.lessons (track_id, sort_order);

-- The program's own pages: policy, best_practices, announcement, home_intro.
create table ai_training.pages (
  key text primary key check (key ~ '^[a-z0-9_]{1,60}$'),
  title text not null check (length(title) <= 300),
  body_md text not null default '' check (length(body_md) <= 500000),
  updated_at timestamptz not null default now()
);

-- A person's response to a lesson, and an editor's review of it. The name and email are copied in so the record still
-- reads correctly after somebody leaves. Private to its author and the editors.
create table ai_training.submissions (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid references ai_training.lessons (id) on delete set null,
  user_id uuid references auth.users (id) on delete set null,
  user_name text not null default '',
  user_email text not null default '',
  title text not null check (length(btrim(title)) between 1 and 300),
  body text not null default '' check (length(body) <= 20000),
  link_url text check (link_url is null or (link_url ~ '^https?://\S+$' and length(link_url) <= 2000)),
  status text not null default 'pending' check (status in ('pending', 'approved', 'changes_requested')),
  feedback text not null default '' check (length(feedback) <= 10000),
  reviewed_by_name text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index submissions_user_idx on ai_training.submissions (user_id, created_at desc);
create index submissions_status_idx on ai_training.submissions (status, created_at desc);

create function ai_training.touch() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;
create trigger lessons_touch before update on ai_training.lessons for each row execute function ai_training.touch();
create trigger pages_touch before update on ai_training.pages for each row execute function ai_training.touch();
create trigger submissions_touch before update on ai_training.submissions for each row execute function ai_training.touch();

alter table ai_training.tracks enable row level security;
alter table ai_training.modules enable row level security;
alter table ai_training.lessons enable row level security;
alter table ai_training.pages enable row level security;
alter table ai_training.submissions enable row level security;
revoke all on all tables in schema ai_training from public, anon, authenticated;
grant all on all tables in schema ai_training to service_role;

/* ── Who ────────────────────────────────────────────────────────────────── */

-- Signed in with any active Hub role (the same test as the sign-in proxy's "no access" page).
create function ai_training.can_read() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from app.user_roles ur
    where ur.user_id = (select auth.uid()) and (ur.expires_at is null or ur.expires_at > now()))
$$;

create function ai_training.can_edit() returns boolean language sql stable security definer set search_path = '' as $$
  select app.has_role('ai_training_editor')
$$;

-- An editor found by email, for a change published from Ask Sunny or Ask Bubbles: an account that can sign in here
-- (confirmed, not banned, not deleted) holding ai_training_editor or hub_admin.
create function ai_training.email_is_editor(p_email text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.users u join app.user_roles ur on ur.user_id = u.id
    where lower(btrim(u.email)) = lower(btrim(p_email)) and length(btrim(coalesce(p_email, ''))) > 3
      and u.email_confirmed_at is not null
      and (u.banned_until is null or u.banned_until <= now())
      and u.deleted_at is null
      and ur.role in ('ai_training_editor', 'hub_admin')
      and (ur.expires_at is null or ur.expires_at > now()))
$$;

-- The name shown on a submission or a review: the person's profile name, else their listed name, else their email.
create function ai_training.name_of(p_user uuid) returns text language plpgsql stable security definer set search_path = '' as $$
declare n text;
begin
  if to_regclass('app.profiles') is not null then
    execute 'select display_name from app.profiles where user_id = $1' into n using p_user;
  end if;
  if n is null and to_regclass('app.person_names') is not null then
    execute 'select name from app.person_names where user_id = $1 order by name limit 1' into n using p_user;
  end if;
  if n is null then select email into n from auth.users where id = p_user; end if;
  return left(coalesce(nullif(btrim(n), ''), 'Someone'), 120);
end $$;

create function ai_training.require_read() returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not ai_training.can_read() then raise exception 'AI Training is for people signed in to the Leadership Hub' using errcode = '42501'; end if;
end $$;

create function ai_training.require_edit() returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not ai_training.can_edit() then raise exception 'only an AI Training editor can do that' using errcode = '42501'; end if;
end $$;

-- Whether a lesson is visible to a reader who is not an editor: published, and not in an archive or missing module.
create function ai_training.lesson_is_public(p_status text, p_module uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select p_status = 'published'
     and (p_module is null or exists (select 1 from ai_training.modules m where m.id = p_module and not m.admin_only))
$$;

revoke all on all functions in schema ai_training from public, anon, authenticated;

/* ── JSON shapes ────────────────────────────────────────────────────────── */

create function ai_training.lesson_json(l ai_training.lessons, p_body boolean) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', l.id, 'track_id', l.track_id, 'module_id', l.module_id, 'slug', l.slug, 'title', l.title,
    'summary', l.summary, 'week_number', l.week_number, 'sort_order', l.sort_order, 'status', l.status,
    'published_at', l.published_at)
    || case when p_body then jsonb_build_object('body_md', l.body_md, 'updated_at', l.updated_at) else '{}'::jsonb end
$$;

create function ai_training.submission_json(s ai_training.submissions) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', s.id, 'lesson_id', s.lesson_id, 'user_name', s.user_name, 'title', s.title, 'body', s.body,
    'link_url', s.link_url, 'status', s.status, 'feedback', s.feedback, 'reviewed_by_name', s.reviewed_by_name,
    'reviewed_at', s.reviewed_at, 'created_at', s.created_at,
    'lesson_title', l.title, 'track_slug', t.slug, 'lesson_slug', l.slug)
  from (select 1) one
  left join ai_training.lessons l on l.id = s.lesson_id
  left join ai_training.tracks t on t.id = l.track_id
$$;
revoke all on function ai_training.lesson_json(ai_training.lessons, boolean), ai_training.submission_json(ai_training.submissions) from public, anon, authenticated;

/* ── Reads ──────────────────────────────────────────────────────────────── */

-- { can_read, can_edit } for the signed-in person. Never raises.
create function public.ai_training_whoami() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('can_read', ai_training.can_read(), 'can_edit', ai_training.can_read() and ai_training.can_edit())
$$;

-- { tracks, modules, lessons (no bodies), can_edit }: everything for an editor, the published program for everyone else.
create function public.ai_training_catalog() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare editor boolean;
begin
  perform ai_training.require_read();
  editor := ai_training.can_edit();
  return jsonb_build_object(
    'can_edit', editor,
    'tracks', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'slug', t.slug, 'title', t.title, 'sort_order', t.sort_order) order by t.sort_order, t.title) from ai_training.tracks t), '[]'::jsonb),
    'modules', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'track_id', m.track_id, 'slug', m.slug, 'title', m.title, 'sort_order', m.sort_order, 'admin_only', m.admin_only) order by m.sort_order, m.title)
      from ai_training.modules m where editor or not m.admin_only), '[]'::jsonb),
    'lessons', coalesce((select jsonb_agg(ai_training.lesson_json(l, false) order by l.sort_order, l.title)
      from ai_training.lessons l where editor or ai_training.lesson_is_public(l.status, l.module_id)), '[]'::jsonb));
end $$;

-- One lesson with its body, track and module, or null when it does not exist FOR THIS READER.
create function public.ai_training_lesson(p_track_slug text, p_slug text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare t ai_training.tracks; l ai_training.lessons; m ai_training.modules;
begin
  perform ai_training.require_read();
  select * into t from ai_training.tracks where slug = p_track_slug;
  if not found then return null; end if;
  select * into l from ai_training.lessons where track_id = t.id and slug = p_slug;
  if not found then return null; end if;
  if not ai_training.can_edit() and not ai_training.lesson_is_public(l.status, l.module_id) then return null; end if;
  select * into m from ai_training.modules where id = l.module_id;
  return jsonb_build_object(
    'track', jsonb_build_object('id', t.id, 'slug', t.slug, 'title', t.title, 'sort_order', t.sort_order),
    'module', case when m.id is null then null else jsonb_build_object('id', m.id, 'track_id', m.track_id, 'slug', m.slug, 'title', m.title, 'sort_order', m.sort_order, 'admin_only', m.admin_only) end,
    'lesson', ai_training.lesson_json(l, true));
end $$;

-- One lesson by id, for the editor. Editors only.
create function public.ai_training_lesson_by_id(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare l ai_training.lessons;
begin
  perform ai_training.require_edit();
  select * into l from ai_training.lessons where id = p_id;
  if not found then return null; end if;
  return ai_training.lesson_json(l, true);
end $$;

create function public.ai_training_pages() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform ai_training.require_read();
  return coalesce((select jsonb_agg(jsonb_build_object('key', p.key, 'title', p.title, 'body_md', p.body_md, 'updated_at', p.updated_at) order by p.key) from ai_training.pages p), '[]'::jsonb);
end $$;

-- The signed-in person's own submissions, newest first.
create function public.ai_training_my_submissions() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform ai_training.require_read();
  return coalesce((select jsonb_agg(x.j order by x.created_at desc) from (
    select ai_training.submission_json(s) j, s.created_at from ai_training.submissions s
    where s.user_id = (select auth.uid()) order by s.created_at desc limit 200) x), '[]'::jsonb);
end $$;

-- Everybody's submissions for review ('pending', 'approved', 'changes_requested' or 'all'). Editors only.
create function public.ai_training_review_list(p_status text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform ai_training.require_edit();
  if p_status is null or p_status not in ('pending', 'approved', 'changes_requested', 'all') then raise exception 'unknown status' using errcode = '22023'; end if;
  return coalesce((select jsonb_agg(x.j order by x.created_at desc) from (
    select ai_training.submission_json(s) j, s.created_at from ai_training.submissions s
    where p_status = 'all' or s.status = p_status order by s.created_at desc limit 300) x), '[]'::jsonb);
end $$;

/* ── Submissions ────────────────────────────────────────────────────────── */

create function ai_training.check_response(p_body text, p_link text) returns void language plpgsql immutable set search_path = '' as $$
begin
  if length(coalesce(p_body, '')) > 20000 then raise exception 'your response is too long (20,000 characters at most)' using errcode = '22023'; end if;
  if p_link is not null and (p_link !~ '^https?://\S+$' or length(p_link) > 2000) then raise exception 'the link must start with http:// or https://' using errcode = '22023'; end if;
  if btrim(coalesce(p_body, '')) = '' and p_link is null then raise exception 'write a response or add a link' using errcode = '22023'; end if;
end $$;
revoke all on function ai_training.check_response(text, text) from public, anon, authenticated;

-- Submit a response to a lesson the person can see. Returns the new submission's id.
create function public.ai_training_submit(p_lesson_id uuid, p_title text, p_body text, p_link_url text) returns uuid language plpgsql security definer set search_path = '' as $$
declare l ai_training.lessons; me uuid := (select auth.uid()); new_id uuid; link text := nullif(btrim(coalesce(p_link_url, '')), '');
begin
  perform ai_training.require_read();
  select * into l from ai_training.lessons where id = p_lesson_id;
  if not found or (not ai_training.can_edit() and not ai_training.lesson_is_public(l.status, l.module_id)) then
    raise exception 'that lesson is not available' using errcode = 'P0002';
  end if;
  perform ai_training.check_response(p_body, link);
  if length(btrim(coalesce(p_title, ''))) > 300 then raise exception 'the title is too long' using errcode = '22023'; end if;
  insert into ai_training.submissions (lesson_id, user_id, user_name, user_email, title, body, link_url)
  values (l.id, me, ai_training.name_of(me), coalesce((select email from auth.users where id = me), ''),
          coalesce(nullif(btrim(coalesce(p_title, '')), ''), l.title), btrim(coalesce(p_body, '')), link)
  returning id into new_id;
  return new_id;
end $$;

-- The author edits their own submission (not once approved); that sends it back to review. False when not theirs or approved.
create function public.ai_training_edit_submission(p_id uuid, p_title text, p_body text, p_link_url text) returns boolean language plpgsql security definer set search_path = '' as $$
declare link text := nullif(btrim(coalesce(p_link_url, '')), '');
begin
  perform ai_training.require_read();
  perform ai_training.check_response(p_body, link);
  if length(btrim(coalesce(p_title, ''))) not between 1 and 300 then raise exception 'the title is required (300 characters at most)' using errcode = '22023'; end if;
  update ai_training.submissions set title = btrim(p_title), body = btrim(coalesce(p_body, '')), link_url = link, status = 'pending'
   where id = p_id and user_id = (select auth.uid()) and status <> 'approved';
  return found;
end $$;

-- An editor's review. Back to 'pending' clears the reviewer.
create function public.ai_training_review(p_id uuid, p_status text, p_feedback text) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform ai_training.require_edit();
  if p_status is null or p_status not in ('pending', 'approved', 'changes_requested') then raise exception 'unknown status' using errcode = '22023'; end if;
  if length(coalesce(p_feedback, '')) > 10000 then raise exception 'the feedback is too long' using errcode = '22023'; end if;
  update ai_training.submissions set status = p_status, feedback = btrim(coalesce(p_feedback, '')),
    reviewed_by_name = case when p_status = 'pending' then null else ai_training.name_of((select auth.uid())) end,
    reviewed_at = case when p_status = 'pending' then null else now() end
   where id = p_id;
  if not found then raise exception 'that submission no longer exists' using errcode = 'P0002'; end if;
end $$;

/* ── Editing the program (editors) ──────────────────────────────────────── */

-- Creates (p_id null) or updates a lesson. Publishing stamps published_at the first time.
-- Returns { id, first_published } (first_published: published now and never before).
create function public.ai_training_save_lesson(p_id uuid, p_track_id uuid, p_module_id uuid, p_slug text, p_title text,
  p_summary text, p_body_md text, p_week_number integer, p_status text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare cur ai_training.lessons; new_id uuid; was_published boolean := false;
begin
  perform ai_training.require_edit();
  if p_status is null or p_status not in ('draft', 'published') then raise exception 'unknown status' using errcode = '22023'; end if;
  if not exists (select 1 from ai_training.tracks where id = p_track_id) then raise exception 'unknown track' using errcode = 'P0002'; end if;
  if p_module_id is not null and not exists (select 1 from ai_training.modules where id = p_module_id and track_id = p_track_id) then
    raise exception 'unknown module' using errcode = 'P0002';
  end if;
  if p_id is not null then
    select * into cur from ai_training.lessons where id = p_id for update;
    if not found then raise exception 'that lesson no longer exists' using errcode = 'P0002'; end if;
    was_published := cur.published_at is not null;
    update ai_training.lessons set track_id = p_track_id, module_id = p_module_id, slug = p_slug, title = btrim(p_title),
      summary = nullif(btrim(coalesce(p_summary, '')), ''), body_md = coalesce(p_body_md, ''), week_number = p_week_number, status = p_status,
      published_at = case when p_status = 'published' then coalesce(cur.published_at, now()) else cur.published_at end
     where id = p_id;
    new_id := p_id;
  else
    insert into ai_training.lessons (track_id, module_id, slug, title, summary, body_md, week_number, status, sort_order, published_at)
    values (p_track_id, p_module_id, p_slug, btrim(p_title), nullif(btrim(coalesce(p_summary, '')), ''), coalesce(p_body_md, ''), p_week_number, p_status,
      coalesce((select max(sort_order) from ai_training.lessons where track_id = p_track_id), 0) + 1,
      case when p_status = 'published' then now() end)
    returning id into new_id;
  end if;
  return jsonb_build_object('id', new_id, 'first_published', p_status = 'published' and not was_published);
end $$;

create function public.ai_training_delete_lesson(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform ai_training.require_edit();
  delete from ai_training.lessons where id = p_id;
end $$;

-- Swaps a lesson with its neighbour in the same track and module.
create function public.ai_training_move_lesson(p_id uuid, p_direction text) returns void language plpgsql security definer set search_path = '' as $$
declare cur ai_training.lessons; nb ai_training.lessons;
begin
  perform ai_training.require_edit();
  if p_direction not in ('up', 'down') then raise exception 'unknown direction' using errcode = '22023'; end if;
  select * into cur from ai_training.lessons where id = p_id;
  if not found then return; end if;
  select * into nb from ai_training.lessons l
   where l.track_id = cur.track_id and l.module_id is not distinct from cur.module_id and l.id <> cur.id
     and case when p_direction = 'up' then l.sort_order < cur.sort_order else l.sort_order > cur.sort_order end
   order by case when p_direction = 'up' then -l.sort_order else l.sort_order end
   limit 1;
  if not found then return; end if;
  update ai_training.lessons set sort_order = nb.sort_order where id = cur.id;
  update ai_training.lessons set sort_order = cur.sort_order where id = nb.id;
end $$;

-- Creates (p_id null) or renames a module. Returns its id.
create function public.ai_training_save_module(p_id uuid, p_track_id uuid, p_title text, p_slug text, p_admin_only boolean) returns uuid language plpgsql security definer set search_path = '' as $$
declare new_id uuid;
begin
  perform ai_training.require_edit();
  if p_id is not null then
    update ai_training.modules set title = btrim(p_title), admin_only = coalesce(p_admin_only, false) where id = p_id;
    if not found then raise exception 'that module no longer exists' using errcode = 'P0002'; end if;
    return p_id;
  end if;
  if not exists (select 1 from ai_training.tracks where id = p_track_id) then raise exception 'unknown track' using errcode = 'P0002'; end if;
  insert into ai_training.modules (track_id, slug, title, admin_only, sort_order)
  values (p_track_id, p_slug, btrim(p_title), coalesce(p_admin_only, false), coalesce((select max(sort_order) from ai_training.modules where track_id = p_track_id), 0) + 1)
  returning id into new_id;
  return new_id;
end $$;

create function public.ai_training_delete_module(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform ai_training.require_edit();
  delete from ai_training.modules where id = p_id;
end $$;

create function public.ai_training_add_track(p_title text, p_slug text) returns uuid language plpgsql security definer set search_path = '' as $$
declare new_id uuid;
begin
  perform ai_training.require_edit();
  insert into ai_training.tracks (slug, title, sort_order)
  values (p_slug, btrim(p_title), coalesce((select max(sort_order) from ai_training.tracks), 0) + 1)
  returning id into new_id;
  return new_id;
end $$;

create function public.ai_training_save_page(p_key text, p_title text, p_body_md text) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform ai_training.require_edit();
  insert into ai_training.pages (key, title, body_md) values (p_key, btrim(p_title), coalesce(p_body_md, ''))
  on conflict (key) do update set title = excluded.title, body_md = excluded.body_md;
end $$;

/* ── A change published from Ask Sunny / Ask Bubbles (service role only) ── */

-- p_bundle: { tracks, modules, lessons, pages } in the importer's column names, already validated by the Hub's server
-- (src/lib/ai-training/import.ts). Checked here again: the editor, then name clashes (before anything is written),
-- then parents before children. Existing tracks keep the Hub's own name and order. Returns
-- { ok: true, counts, newly_published: [lesson ids published here for the first time] } or { ok: false, status, error }.
create function public.ai_training_sync_receive(p_actor_email text, p_bundle jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r jsonb; other text; fresh jsonb := '[]'::jsonb; n_tracks int := 0; n_modules int := 0; n_lessons int := 0; n_pages int := 0;
begin
  if not ai_training.email_is_editor(p_actor_email) then
    return jsonb_build_object('ok', false, 'status', 403, 'error', 'you are not an AI Training editor in the Leadership Hub');
  end if;
  if p_bundle is null or jsonb_typeof(p_bundle) <> 'object' then
    return jsonb_build_object('ok', false, 'status', 400, 'error', 'the change could not be read');
  end if;

  for r in select * from jsonb_array_elements(coalesce(p_bundle -> 'tracks', '[]')) loop
    if exists (select 1 from ai_training.tracks t where t.slug = r ->> 'slug' and t.id <> (r ->> 'id')::uuid) then
      return jsonb_build_object('ok', false, 'status', 409, 'error', format('it already has a different training track named like "%s". Ask for help to line the two apps'' tracks up.', r ->> 'title'));
    end if;
  end loop;
  for r in select * from jsonb_array_elements(coalesce(p_bundle -> 'modules', '[]')) loop
    select m.title into other from ai_training.modules m where m.track_id = (r ->> 'track_id')::uuid and m.slug = r ->> 'slug' and m.id <> (r ->> 'id')::uuid limit 1;
    if other is not null then
      return jsonb_build_object('ok', false, 'status', 409, 'error', format('it already has a different module called "%s" in this track. Rename this module and save again.', other));
    end if;
  end loop;
  for r in select * from jsonb_array_elements(coalesce(p_bundle -> 'lessons', '[]')) loop
    select l.title into other from ai_training.lessons l where l.track_id = (r ->> 'track_id')::uuid and l.slug = r ->> 'slug' and l.id <> (r ->> 'id')::uuid limit 1;
    if other is not null then
      return jsonb_build_object('ok', false, 'status', 409, 'error', format('it already has a different lesson ("%s") using the web address "%s". Change this lesson''s web address and save again.', other, r ->> 'slug'));
    end if;
  end loop;

  for r in select * from jsonb_array_elements(coalesce(p_bundle -> 'tracks', '[]')) loop
    insert into ai_training.tracks (id, slug, title, sort_order)
    values ((r ->> 'id')::uuid, r ->> 'slug', r ->> 'title', coalesce((r ->> 'sort_order')::int, 0))
    on conflict (id) do nothing;
    n_tracks := n_tracks + 1;
  end loop;
  for r in select * from jsonb_array_elements(coalesce(p_bundle -> 'modules', '[]')) loop
    insert into ai_training.modules (id, track_id, slug, title, sort_order, admin_only)
    values ((r ->> 'id')::uuid, (r ->> 'track_id')::uuid, r ->> 'slug', r ->> 'title', coalesce((r ->> 'sort_order')::int, 0), coalesce((r ->> 'admin_only')::boolean, false))
    on conflict (id) do update set track_id = excluded.track_id, slug = excluded.slug, title = excluded.title, sort_order = excluded.sort_order, admin_only = excluded.admin_only;
    n_modules := n_modules + 1;
  end loop;
  for r in select * from jsonb_array_elements(coalesce(p_bundle -> 'lessons', '[]')) loop
    if r ->> 'status' = 'published' and not exists (select 1 from ai_training.lessons l where l.id = (r ->> 'id')::uuid and l.published_at is not null) then
      fresh := fresh || to_jsonb(r ->> 'id');
    end if;
    insert into ai_training.lessons (id, track_id, module_id, slug, title, summary, body_md, week_number, sort_order, status, published_at)
    values ((r ->> 'id')::uuid, (r ->> 'track_id')::uuid, nullif(r ->> 'module_id', '')::uuid, r ->> 'slug', r ->> 'title', r ->> 'summary',
      coalesce(r ->> 'body_md', ''), (r ->> 'week_number')::int, coalesce((r ->> 'sort_order')::int, 0), coalesce(r ->> 'status', 'draft'),
      case when r ->> 'status' = 'published' then coalesce((r ->> 'published_at')::timestamptz, now()) else (r ->> 'published_at')::timestamptz end)
    on conflict (id) do update set track_id = excluded.track_id, module_id = excluded.module_id, slug = excluded.slug, title = excluded.title,
      summary = excluded.summary, body_md = excluded.body_md, week_number = excluded.week_number, sort_order = excluded.sort_order,
      status = excluded.status, published_at = coalesce(ai_training.lessons.published_at, excluded.published_at);
    n_lessons := n_lessons + 1;
  end loop;
  for r in select * from jsonb_array_elements(coalesce(p_bundle -> 'pages', '[]')) loop
    insert into ai_training.pages (key, title, body_md) values (r ->> 'key', coalesce(r ->> 'title', r ->> 'key'), coalesce(r ->> 'body_md', ''))
    on conflict (key) do update set title = excluded.title, body_md = excluded.body_md;
    n_pages := n_pages + 1;
  end loop;

  return jsonb_build_object('ok', true, 'counts', jsonb_build_object('tracks', n_tracks, 'modules', n_modules, 'lessons', n_lessons, 'pages', n_pages), 'newly_published', fresh);
exception
  when unique_violation then
    return jsonb_build_object('ok', false, 'status', 409, 'error', 'another lesson or module there already uses that name or web address');
  when check_violation or invalid_text_representation or foreign_key_violation or not_null_violation or invalid_datetime_format or numeric_value_out_of_range then
    return jsonb_build_object('ok', false, 'status', 400, 'error', 'the change has a value the Leadership Hub cannot store');
end $$;

/* ── Grants ─────────────────────────────────────────────────────────────── */

do $$
declare f text;
begin
  foreach f in array array[
    'ai_training_whoami()', 'ai_training_catalog()', 'ai_training_lesson(text, text)', 'ai_training_lesson_by_id(uuid)',
    'ai_training_pages()', 'ai_training_my_submissions()', 'ai_training_review_list(text)',
    'ai_training_submit(uuid, text, text, text)', 'ai_training_edit_submission(uuid, text, text, text)', 'ai_training_review(uuid, text, text)',
    'ai_training_save_lesson(uuid, uuid, uuid, text, text, text, text, integer, text)', 'ai_training_delete_lesson(uuid)',
    'ai_training_move_lesson(uuid, text)', 'ai_training_save_module(uuid, uuid, text, text, boolean)', 'ai_training_delete_module(uuid)',
    'ai_training_add_track(text, text)', 'ai_training_save_page(text, text, text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

revoke all on function public.ai_training_sync_receive(text, jsonb) from public, anon, authenticated;
grant execute on function public.ai_training_sync_receive(text, jsonb) to service_role;
