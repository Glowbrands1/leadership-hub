-- DRAFT, not applied to any project. Lets a partner app (Ask Sunny) open an allowlisted L10 meeting for one of its
-- signed-in people, acting as that person's Hub account, with the SAME checks, history and notifications as the Hub.
--
-- 1. One role check. app.has_role_for(user, role) holds the rule (the role or hub_admin, unexpired);
--    app.has_role(role) is now has_role_for(auth.uid(), role), and l10.user_can_open uses it too, so they cannot differ.
-- 2. One body per write. The bodies of l10_save_meeting, l10_end_meeting, the history screen, l10_meeting_people and
--    the notification reads/marks move into internal l10._*_as(user, ...) functions (no grants to anyone). The public
--    functions keep their signatures and behaviour and become thin wrappers that pass auth.uid(). The partner wrappers
--    pass the Hub user found from the partner's email. A save from either app therefore writes the same history row
--    and runs the same notification recorder.
-- 3. One allowlist, per partner. l10.partner_meetings lists, for each partner app, the meetings it may open (seeded:
--    ask-sunny -> stc-dm only). Every partner wrapper takes the partner id the Hub verified (each partner signs with
--    its own secret) and refuses any other meeting (42501) before doing anything; notifications from other meetings
--    are never returned or marked through the partner path. Only Hub accounts that can sign in are matched (confirmed
--    email, not banned, not deleted).
-- 3b. Replay protection: l10.partner_nonces keeps each request's one-time nonce for ten minutes (unique), so a
--    captured request cannot be replayed on any server instance.
-- 4. Partner wrappers are public.l10_partner_* (first argument: the verified partner id) and are executable by
--    service_role ONLY. The Hub calls them from one
--    server-only module behind /api/partner/*; the partner app never holds the service key.
--
-- Unchanged on purpose: l10_load_meeting, l10_my_meetings and l10_list_recaps stay SECURITY INVOKER over RLS (the
-- partner path has its own definer readers with the same filters), and no table, policy or grant on a table changes.

/* ── 1. Role check ─────────────────────────────────────────────────────── */

create function app.has_role_for(p_user uuid, wanted text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_user is not null and exists (
    select 1
    from app.user_roles ur
    where ur.user_id = p_user
      and ur.role in (wanted, 'hub_admin')
      and (ur.expires_at is null or ur.expires_at > now())
  );
$$;
-- Never callable through the API: it would let anyone ask about other people's roles.
revoke all on function app.has_role_for(uuid, text) from public, anon, authenticated, service_role;

create or replace function app.has_role(wanted text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select app.has_role_for((select auth.uid()), wanted) $$;

create or replace function l10.user_can_open(p_user uuid, p_key text)
returns boolean language sql stable security definer set search_path = ''
as $$ select app.has_role_for(p_user, l10.role_for(p_key)) $$;

/* ── 2. Allowlist ──────────────────────────────────────────────────────── */

create table l10.partner_meetings (
  partner_id  text not null check (partner_id ~ '^[a-z][a-z0-9-]{1,30}$'),
  meeting_key text not null references l10.meetings (key),
  note        text not null default '',
  primary key (partner_id, meeting_key)
);
alter table l10.partner_meetings enable row level security;
revoke all on l10.partner_meetings from public, anon, authenticated;
grant select on l10.partner_meetings to service_role;

insert into l10.partner_meetings (partner_id, meeting_key, note) values ('ask-sunny', 'stc-dm', 'Ask Sunny: STC DM L10');

create table l10.partner_nonces (
  nonce      text primary key check (nonce ~ '^[A-Za-z0-9_-]{16,64}$'),
  partner_id text not null,
  seen_at    timestamptz not null default now()
);
create index l10_partner_nonces_seen_idx on l10.partner_nonces (seen_at);
alter table l10.partner_nonces enable row level security;
revoke all on l10.partner_nonces from public, anon, authenticated, service_role;

/* ── 3. Internal bodies (taking the acting user) ───────────────────────── */

create function l10._save_meeting_as(p_user uuid, p_meeting_key text, p_expected_version integer, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  current_row l10.meeting_state;
  new_version integer;
  old_data jsonb;
begin
  if not exists (select 1 from l10.meetings where key = p_meeting_key) then
    raise exception 'unknown meeting' using errcode = '22023';
  end if;
  if not app.has_role_for(p_user, l10.role_for(p_meeting_key)) then
    raise exception 'no access to this meeting' using errcode = '42501';
  end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' then
    raise exception 'the meeting document must be a JSON object' using errcode = '22023';
  end if;
  if octet_length(p_data::text) > 1048576 then
    raise exception 'the meeting document is over 1 MB' using errcode = '22023';
  end if;

  select * into current_row from l10.meeting_state where meeting_key = p_meeting_key for update;

  if not found then
    if p_expected_version <> 0 then
      raise exception 'stale: nothing is saved yet' using errcode = 'L1001';
    end if;
    new_version := 1;
    old_data := '{}'::jsonb;
    insert into l10.meeting_state (meeting_key, data, version, updated_by)
    values (p_meeting_key, p_data, 1, p_user);
  else
    if current_row.version <> p_expected_version then
      raise exception 'stale: saved version is %, yours is %', current_row.version, p_expected_version
        using errcode = 'L1001';
    end if;
    old_data := current_row.data;
    insert into l10.meeting_state_history (meeting_key, version, data, saved_at, saved_by)
    values (current_row.meeting_key, current_row.version, current_row.data, current_row.updated_at, current_row.updated_by);
    new_version := current_row.version + 1;
    update l10.meeting_state
       set data = p_data, version = new_version, updated_at = now(), updated_by = p_user
     where meeting_key = p_meeting_key;
  end if;

  -- Notifications: compare old and new in this same transaction. Never raises.
  perform l10.record_changes(p_meeting_key, old_data, p_data, p_user);

  return jsonb_build_object('version', new_version, 'updated_at', now());
end;
$$;

create function l10._end_meeting_as(
  p_user             uuid,
  p_meeting_key      text,
  p_session_id       text,
  p_cascade          text,
  p_rating_avg       numeric,
  p_duration_seconds integer,
  p_attendees        jsonb,
  p_open_todos       jsonb,
  p_resolved_issues  jsonb
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  row_id   uuid;
  inserted boolean;
begin
  if not exists (select 1 from l10.meetings where key = p_meeting_key) then
    raise exception 'unknown meeting' using errcode = '22023';
  end if;
  if not app.has_role_for(p_user, l10.role_for(p_meeting_key)) then
    raise exception 'no access to this meeting' using errcode = '42501';
  end if;
  if p_session_id is null or length(p_session_id) not between 1 and 64 then
    raise exception 'the session id must be 1 to 64 characters' using errcode = '22023';
  end if;
  if p_rating_avg is not null and (p_rating_avg < 1 or p_rating_avg > 10) then
    raise exception 'the rating must be between 1 and 10' using errcode = '22023';
  end if;
  if p_duration_seconds is null or p_duration_seconds < 0 or p_duration_seconds > 86400 then
    raise exception 'the duration must be 0 to 86400 seconds' using errcode = '22023';
  end if;
  if jsonb_typeof(coalesce(p_attendees, 'null'::jsonb)) <> 'array'
     or jsonb_typeof(coalesce(p_open_todos, 'null'::jsonb)) <> 'array'
     or jsonb_typeof(coalesce(p_resolved_issues, 'null'::jsonb)) <> 'array' then
    raise exception 'attendees, to-dos and issues must be JSON arrays' using errcode = '22023';
  end if;
  if octet_length(p_attendees::text) + octet_length(p_open_todos::text) + octet_length(p_resolved_issues::text) + coalesce(length(p_cascade), 0) > 262144 then
    raise exception 'the recap is over 256 KB' using errcode = '22023';
  end if;

  -- New recap, or replace an auto-saved one for this session (keeping its held_at); a recap someone
  -- saved on purpose is never changed.
  insert into l10.meeting_recaps
    (meeting_key, session_id, cascade, rating_avg, attendee_count, duration_seconds, attendees, open_todos, resolved_issues, created_by)
  values
    (p_meeting_key, p_session_id, p_cascade, p_rating_avg, jsonb_array_length(p_attendees), p_duration_seconds,
     p_attendees, p_open_todos, p_resolved_issues, p_user)
  on conflict (meeting_key, session_id) do update
     set cascade = excluded.cascade, rating_avg = excluded.rating_avg, attendee_count = excluded.attendee_count,
         duration_seconds = excluded.duration_seconds, attendees = excluded.attendees, open_todos = excluded.open_todos,
         resolved_issues = excluded.resolved_issues, created_by = excluded.created_by, auto_saved = false
   where l10.meeting_recaps.auto_saved
  returning id, (xmax = 0) into row_id, inserted;

  if row_id is not null and inserted then
    -- Recap note for the meeting's members (once: a repeated call for the same session is not "created").
    perform l10.record_recap(p_meeting_key, row_id, p_rating_avg, jsonb_array_length(p_attendees), p_user);
    return jsonb_build_object('created', true, 'id', row_id);
  end if;
  if row_id is not null then
    -- Replaced an auto-saved recap: members were already told about it, so no second note.
    return jsonb_build_object('created', true, 'replaced', true, 'id', row_id);
  end if;
  return jsonb_build_object('created', false,
    'id', (select id from l10.meeting_recaps where meeting_key = p_meeting_key and session_id = p_session_id));
end;
$$;

create function l10._history_list_as(p_user uuid, p_meeting_key text, p_limit integer, p_before_version integer)
returns table (version integer, saved_at timestamptz, saved_by_name text, is_current boolean, is_import boolean, source text, bytes integer)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists (select 1 from l10.meetings m where m.key = p_meeting_key) then
    return;
  end if;
  if not app.has_role_for(p_user, l10.role_for(p_meeting_key)) then
    return;
  end if;
  return query
  with all_versions as (
    select h.version, h.saved_at, h.saved_by, h.data, false as is_current
      from l10.meeting_state_history h where h.meeting_key = p_meeting_key
    union all
    select s.version, s.updated_at, s.updated_by, s.data, true
      from l10.meeting_state s where s.meeting_key = p_meeting_key
  ), marked as (
    select a.*,
           coalesce(a.data -> '_source' ->> 'from', a.data ->> 'source') as src,
           lag(jsonb_exists(a.data, '_source')) over (order by a.version) as prev_marked
      from all_versions a
  )
  select m.version, m.saved_at, p.display_name, m.is_current,
         (m.saved_by is null and m.src is not null and m.prev_marked is distinct from true),
         m.src, octet_length(m.data::text)
    from marked m
    left join app.profiles p on p.user_id = m.saved_by
   where p_before_version is null or m.version < p_before_version
   order by m.version desc
   limit least(greatest(coalesce(p_limit, 30), 1), 100);
end;
$$;

create function l10._history_get_as(p_user uuid, p_meeting_key text, p_version integer)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  doc jsonb;
begin
  if not app.has_role_for(p_user, l10.role_for(p_meeting_key)) then
    return null;
  end if;
  select s.data into doc from l10.meeting_state s where s.meeting_key = p_meeting_key and s.version = p_version;
  if doc is null then
    select h.data into doc from l10.meeting_state_history h where h.meeting_key = p_meeting_key and h.version = p_version;
  end if;
  return doc;
end;
$$;

create function l10._history_range_as(p_user uuid, p_meeting_key text, p_from_version integer, p_to_version integer)
returns table (version integer, data jsonb)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not app.has_role_for(p_user, l10.role_for(p_meeting_key)) then
    return;
  end if;
  if p_to_version - p_from_version > 30 then
    raise exception 'ask for at most 31 versions at a time' using errcode = '22023';
  end if;
  return query
  select h.version, h.data from l10.meeting_state_history h
   where h.meeting_key = p_meeting_key and h.version between p_from_version and p_to_version
  union all
  select s.version, s.data from l10.meeting_state s
   where s.meeting_key = p_meeting_key and s.version between p_from_version and p_to_version
  order by 1;
end;
$$;

create function l10._meeting_people_as(p_user uuid, p_meeting_key text)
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
    from (select distinct ur.user_id as uid from app.user_roles ur
          where ur.role in (l10.role_for(p_meeting_key), 'hub_admin')
            and (ur.expires_at is null or ur.expires_at > now())) u
    cross join lateral (select u.uid, l10.display_name_known(u.uid) as nm) p
    where p.nm is not null
    order by p.nm, p.uid;
end;
$$;

-- p_keys: only notes for these meetings (null = every meeting, as the Hub shows them).
create function l10._notifications_list_as(p_user uuid, p_limit integer, p_unread_only boolean, p_keys text[])
returns table (id uuid, kind text, meeting_key text, meeting_name text, item_id text, excerpt text,
               actor_id uuid, actor_name text, count integer, created_at timestamptz, updated_at timestamptz,
               read_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select n.id, n.kind, n.meeting_key, m.name, n.item_id, n.excerpt, n.actor_id, n.actor_name, n.count,
         n.created_at, n.updated_at, n.read_at
  from app.notifications n
  join l10.meetings m on m.key = n.meeting_key
  where p_user is not null
    and n.recipient = p_user
    and app.has_role_for(p_user, l10.role_for(n.meeting_key))
    and (p_keys is null or n.meeting_key = any(p_keys))
    and (n.read_at is null or n.read_at > now() - interval '90 days')
    and (not coalesce(p_unread_only, false) or n.read_at is null)
  order by n.updated_at desc
  limit least(greatest(coalesce(p_limit, 50), 1), 200)
$$;

create function l10._notifications_unread_count_as(p_user uuid, p_keys text[])
returns integer
language sql stable security definer set search_path = ''
as $$
  select count(*)::integer from app.notifications n
  where p_user is not null and n.recipient = p_user and n.read_at is null
    and app.has_role_for(p_user, l10.role_for(n.meeting_key))
    and (p_keys is null or n.meeting_key = any(p_keys))
$$;

create function l10._notifications_mark_read_as(p_user uuid, p_ids uuid[], p_keys text[])
returns integer
language plpgsql security definer set search_path = ''
as $$
declare c integer;
begin
  update app.notifications n set read_at = now()
   where p_user is not null and n.recipient = p_user and n.read_at is null
     and n.id = any(coalesce(p_ids, '{}'::uuid[]))
     and (p_keys is null or n.meeting_key = any(p_keys));
  get diagnostics c = row_count;
  return c;
end;
$$;

create function l10._notifications_mark_all_read_as(p_user uuid, p_keys text[])
returns integer
language plpgsql security definer set search_path = ''
as $$
declare c integer;
begin
  update app.notifications n set read_at = now()
   where p_user is not null and n.recipient = p_user and n.read_at is null
     and (p_keys is null or n.meeting_key = any(p_keys));
  get diagnostics c = row_count;
  return c;
end;
$$;

-- Partner-only readers (the Hub's own readers are SECURITY INVOKER over RLS and stay as they are).
create function l10._load_meeting_as(p_user uuid, p_meeting_key text)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('version', s.version, 'updated_at', s.updated_at, 'data', s.data)
  from l10.meeting_state s
  where s.meeting_key = p_meeting_key and app.has_role_for(p_user, l10.role_for(s.meeting_key))
$$;

create function l10._list_recaps_as(p_user uuid, p_meeting_key text, p_limit integer)
returns setof l10.meeting_recaps
language sql stable security definer set search_path = ''
as $$
  select * from l10.meeting_recaps r
  where r.deleted_at is null and r.meeting_key = p_meeting_key
    and app.has_role_for(p_user, l10.role_for(r.meeting_key))
  order by r.held_at desc
  limit least(greatest(coalesce(p_limit, 50), 1), 200)
$$;

revoke all on function
  l10._save_meeting_as(uuid, text, integer, jsonb),
  l10._end_meeting_as(uuid, text, text, text, numeric, integer, jsonb, jsonb, jsonb),
  l10._history_list_as(uuid, text, integer, integer),
  l10._history_get_as(uuid, text, integer),
  l10._history_range_as(uuid, text, integer, integer),
  l10._meeting_people_as(uuid, text),
  l10._notifications_list_as(uuid, integer, boolean, text[]),
  l10._notifications_unread_count_as(uuid, text[]),
  l10._notifications_mark_read_as(uuid, uuid[], text[]),
  l10._notifications_mark_all_read_as(uuid, text[]),
  l10._load_meeting_as(uuid, text),
  l10._list_recaps_as(uuid, text, integer)
from public, anon, authenticated, service_role;

/* ── 4. The Hub's own functions: same signatures, now thin wrappers ────── */

create or replace function public.l10_save_meeting(p_meeting_key text, p_expected_version integer, p_data jsonb)
returns jsonb
language sql security definer set search_path = ''
as $$ select l10._save_meeting_as((select auth.uid()), p_meeting_key, p_expected_version, p_data) $$;

create or replace function public.l10_end_meeting(
  p_meeting_key      text,
  p_session_id       text,
  p_cascade          text,
  p_rating_avg       numeric,
  p_duration_seconds integer,
  p_attendees        jsonb,
  p_open_todos       jsonb,
  p_resolved_issues  jsonb
)
returns jsonb
language sql security definer set search_path = ''
as $$
  select l10._end_meeting_as((select auth.uid()), p_meeting_key, p_session_id, p_cascade, p_rating_avg,
                             p_duration_seconds, p_attendees, p_open_todos, p_resolved_issues)
$$;

create or replace function public.l10_history_list(p_meeting_key text, p_limit integer default 30, p_before_version integer default null)
returns table (version integer, saved_at timestamptz, saved_by_name text, is_current boolean, is_import boolean, source text, bytes integer)
language sql stable security definer set search_path = ''
as $$ select * from l10._history_list_as((select auth.uid()), p_meeting_key, p_limit, p_before_version) $$;

create or replace function public.l10_history_get(p_meeting_key text, p_version integer)
returns jsonb
language sql stable security definer set search_path = ''
as $$ select l10._history_get_as((select auth.uid()), p_meeting_key, p_version) $$;

create or replace function public.l10_history_range(p_meeting_key text, p_from_version integer, p_to_version integer)
returns table (version integer, data jsonb)
language sql stable security definer set search_path = ''
as $$ select * from l10._history_range_as((select auth.uid()), p_meeting_key, p_from_version, p_to_version) $$;

create or replace function public.l10_meeting_people(p_meeting_key text)
returns table (id uuid, name text)
language sql stable security definer set search_path = ''
as $$ select * from l10._meeting_people_as((select auth.uid()), p_meeting_key) $$;

create or replace function public.notifications_list(p_limit integer default 50, p_unread_only boolean default false)
returns table (id uuid, kind text, meeting_key text, meeting_name text, item_id text, excerpt text,
               actor_id uuid, actor_name text, count integer, created_at timestamptz, updated_at timestamptz,
               read_at timestamptz)
language sql stable security definer set search_path = ''
as $$ select * from l10._notifications_list_as((select auth.uid()), p_limit, p_unread_only, null) $$;

create or replace function public.notifications_unread_count()
returns integer
language sql stable security definer set search_path = ''
as $$ select l10._notifications_unread_count_as((select auth.uid()), null) $$;

create or replace function public.notifications_mark_read(p_ids uuid[])
returns integer
language sql security definer set search_path = ''
as $$ select l10._notifications_mark_read_as((select auth.uid()), p_ids, null) $$;

create or replace function public.notifications_mark_all_read()
returns integer
language sql security definer set search_path = ''
as $$ select l10._notifications_mark_all_read_as((select auth.uid()), null) $$;

/* ── 5. Partner wrappers (service_role only) ───────────────────────────── */

-- The Hub user for a partner's email (case-insensitive, trimmed), or null when there is none, more than one, or the
-- account cannot sign in.
create function l10._partner_user(p_email text)
returns uuid
language sql stable security definer set search_path = ''
as $$
  select case when count(*) = 1 then min(u.id::text)::uuid end
  from auth.users u
  where p_email is not null and btrim(p_email) <> '' and lower(u.email) = lower(btrim(p_email))
    -- Only accounts that can sign in: a confirmed address, not banned, not deleted.
    and u.email_confirmed_at is not null
    and (u.banned_until is null or u.banned_until <= now())
    and u.deleted_at is null
$$;

-- The acting user for one allowlisted meeting. 42501 for a meeting off the allowlist, an unknown email, or a person
-- without the meeting's role: the caller cannot tell these apart.
create function l10._partner_user_for(p_partner text, p_email text, p_meeting_key text)
returns uuid
language plpgsql stable security definer set search_path = ''
as $$
declare
  uid uuid;
begin
  if not exists (select 1 from l10.partner_meetings pm where pm.partner_id = p_partner and pm.meeting_key = p_meeting_key) then
    raise exception 'no access to this meeting' using errcode = '42501';
  end if;
  uid := l10._partner_user(p_email);
  if not app.has_role_for(uid, l10.role_for(p_meeting_key)) then
    raise exception 'no access to this meeting' using errcode = '42501';
  end if;
  return uid;
end;
$$;

create function l10._partner_keys(p_partner text)
returns text[]
language sql stable security definer set search_path = ''
as $$ select coalesce(array_agg(meeting_key order by meeting_key), '{}'::text[]) from l10.partner_meetings where partner_id = p_partner $$;

revoke all on function l10._partner_user(text), l10._partner_user_for(text, text, text), l10._partner_keys(text)
  from public, anon, authenticated, service_role;

-- One use per nonce, across every server instance: true the first time, false for a replay. Old nonces (ten minutes,
-- twice the signature window) are cleared on the way.
create function public.l10_partner_claim_nonce(p_partner text, p_nonce text)
returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  delete from l10.partner_nonces where seen_at < now() - interval '10 minutes';
  insert into l10.partner_nonces (nonce, partner_id) values (p_nonce, p_partner) on conflict (nonce) do nothing;
  return found;
exception when check_violation then
  return false;
end;
$$;

-- Allowlisted meetings this person may open, with the acting user's id and display name (never the email).
create function public.l10_partner_whoami(p_partner text, p_email text)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  uid uuid := l10._partner_user(p_email);
begin
  if uid is null then
    return jsonb_build_object('user_id', null, 'name', null, 'meetings', '[]'::jsonb);
  end if;
  return jsonb_build_object(
    'user_id', uid,
    'name', l10.display_name_known(uid),
    'meetings', coalesce((
      select jsonb_agg(jsonb_build_object('key', m.key, 'name', m.name, 'team', m.team, 'cadence', m.cadence,
                                          'description', m.description) order by m.key)
      from l10.meetings m
      join l10.partner_meetings pm on pm.meeting_key = m.key and pm.partner_id = p_partner
      where app.has_role_for(uid, l10.role_for(m.key))), '[]'::jsonb));
end;
$$;

create function public.l10_partner_load_meeting(p_partner text, p_email text, p_meeting_key text)
returns jsonb
language sql stable security definer set search_path = ''
as $$ select l10._load_meeting_as(l10._partner_user_for(p_partner, p_email, p_meeting_key), p_meeting_key) $$;

create function public.l10_partner_save_meeting(p_partner text, p_email text, p_meeting_key text, p_expected_version integer, p_data jsonb)
returns jsonb
language sql security definer set search_path = ''
as $$ select l10._save_meeting_as(l10._partner_user_for(p_partner, p_email, p_meeting_key), p_meeting_key, p_expected_version, p_data) $$;

create function public.l10_partner_end_meeting(
  p_partner          text,
  p_email            text,
  p_meeting_key      text,
  p_session_id       text,
  p_cascade          text,
  p_rating_avg       numeric,
  p_duration_seconds integer,
  p_attendees        jsonb,
  p_open_todos       jsonb,
  p_resolved_issues  jsonb
)
returns jsonb
language sql security definer set search_path = ''
as $$
  select l10._end_meeting_as(l10._partner_user_for(p_partner, p_email, p_meeting_key), p_meeting_key, p_session_id, p_cascade,
                             p_rating_avg, p_duration_seconds, p_attendees, p_open_todos, p_resolved_issues)
$$;

create function public.l10_partner_list_recaps(p_partner text, p_email text, p_meeting_key text, p_limit integer default 50)
returns setof l10.meeting_recaps
language sql stable security definer set search_path = ''
as $$ select * from l10._list_recaps_as(l10._partner_user_for(p_partner, p_email, p_meeting_key), p_meeting_key, p_limit) $$;

create function public.l10_partner_history_list(p_partner text, p_email text, p_meeting_key text, p_limit integer default 30, p_before_version integer default null)
returns table (version integer, saved_at timestamptz, saved_by_name text, is_current boolean, is_import boolean, source text, bytes integer)
language sql stable security definer set search_path = ''
as $$ select * from l10._history_list_as(l10._partner_user_for(p_partner, p_email, p_meeting_key), p_meeting_key, p_limit, p_before_version) $$;

create function public.l10_partner_history_get(p_partner text, p_email text, p_meeting_key text, p_version integer)
returns jsonb
language sql stable security definer set search_path = ''
as $$ select l10._history_get_as(l10._partner_user_for(p_partner, p_email, p_meeting_key), p_meeting_key, p_version) $$;

create function public.l10_partner_history_range(p_partner text, p_email text, p_meeting_key text, p_from_version integer, p_to_version integer)
returns table (version integer, data jsonb)
language sql stable security definer set search_path = ''
as $$ select * from l10._history_range_as(l10._partner_user_for(p_partner, p_email, p_meeting_key), p_meeting_key, p_from_version, p_to_version) $$;

create function public.l10_partner_meeting_people(p_partner text, p_email text, p_meeting_key text)
returns table (id uuid, name text)
language sql stable security definer set search_path = ''
as $$ select * from l10._meeting_people_as(l10._partner_user_for(p_partner, p_email, p_meeting_key), p_meeting_key) $$;

-- Notifications: only the person's own notes, and only for allowlisted meetings.
create function public.l10_partner_notifications_list(p_partner text, p_email text, p_limit integer default 50, p_unread_only boolean default false)
returns table (id uuid, kind text, meeting_key text, meeting_name text, item_id text, excerpt text,
               actor_id uuid, actor_name text, count integer, created_at timestamptz, updated_at timestamptz,
               read_at timestamptz)
language sql stable security definer set search_path = ''
as $$ select * from l10._notifications_list_as(l10._partner_user(p_email), p_limit, p_unread_only, l10._partner_keys(p_partner)) $$;

create function public.l10_partner_notifications_unread_count(p_partner text, p_email text)
returns integer
language sql stable security definer set search_path = ''
as $$ select l10._notifications_unread_count_as(l10._partner_user(p_email), l10._partner_keys(p_partner)) $$;

create function public.l10_partner_notifications_mark_read(p_partner text, p_email text, p_ids uuid[])
returns integer
language sql security definer set search_path = ''
as $$ select l10._notifications_mark_read_as(l10._partner_user(p_email), p_ids, l10._partner_keys(p_partner)) $$;

create function public.l10_partner_notifications_mark_all_read(p_partner text, p_email text)
returns integer
language sql security definer set search_path = ''
as $$ select l10._notifications_mark_all_read_as(l10._partner_user(p_email), l10._partner_keys(p_partner)) $$;

revoke all on function
  public.l10_partner_claim_nonce(text, text),
  public.l10_partner_whoami(text, text),
  public.l10_partner_load_meeting(text, text, text),
  public.l10_partner_save_meeting(text, text, text, integer, jsonb),
  public.l10_partner_end_meeting(text, text, text, text, text, numeric, integer, jsonb, jsonb, jsonb),
  public.l10_partner_list_recaps(text, text, text, integer),
  public.l10_partner_history_list(text, text, text, integer, integer),
  public.l10_partner_history_get(text, text, text, integer),
  public.l10_partner_history_range(text, text, text, integer, integer),
  public.l10_partner_meeting_people(text, text, text),
  public.l10_partner_notifications_list(text, text, integer, boolean),
  public.l10_partner_notifications_unread_count(text, text),
  public.l10_partner_notifications_mark_read(text, text, uuid[]),
  public.l10_partner_notifications_mark_all_read(text, text)
from public, anon, authenticated;
grant execute on function
  public.l10_partner_claim_nonce(text, text),
  public.l10_partner_whoami(text, text),
  public.l10_partner_load_meeting(text, text, text),
  public.l10_partner_save_meeting(text, text, text, integer, jsonb),
  public.l10_partner_end_meeting(text, text, text, text, text, numeric, integer, jsonb, jsonb, jsonb),
  public.l10_partner_list_recaps(text, text, text, integer),
  public.l10_partner_history_list(text, text, text, integer, integer),
  public.l10_partner_history_get(text, text, text, integer),
  public.l10_partner_history_range(text, text, text, integer, integer),
  public.l10_partner_meeting_people(text, text, text),
  public.l10_partner_notifications_list(text, text, integer, boolean),
  public.l10_partner_notifications_unread_count(text, text),
  public.l10_partner_notifications_mark_read(text, text, uuid[]),
  public.l10_partner_notifications_mark_all_read(text, text)
to service_role;
