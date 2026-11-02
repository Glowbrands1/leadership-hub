-- DRAFT, not applied to any project. Do not apply without the user's explicit yes.
--
-- The company tracker: quarterly measurables (and, in later slices, the 3-year glide path settings and Team Health
-- pulses) as ONE versioned JSON document, saved the same way as a meeting: every save names the version it was
-- based on (a stale save is refused with L1001), and every replaced version is kept in an append-only history.
--
-- Who may do what (checked here, not in the app):
--   read     anyone who can open the Leadership meeting (meeting_leadership) or a hub_admin
--   save     hub_admin only (a restore is a save of an old version)
-- No role is granted by this migration, and no names or data are written: the document starts empty.

create table l10.tracker_state (
  id          text primary key default 'company' check (id = 'company'),
  data        jsonb not null default '{}'::jsonb,
  version     integer not null default 1,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references auth.users (id) on delete set null
);

create table l10.tracker_history (
  id          bigint generated always as identity primary key,
  version     integer not null unique,
  data        jsonb not null,
  saved_at    timestamptz not null,
  -- Plain uuid, not a foreign key: history is append-only (see l10.meeting_state_history).
  saved_by    uuid
);

-- Direct table access is closed; everything goes through the functions below.
alter table l10.tracker_state enable row level security;
alter table l10.tracker_history enable row level security;
revoke all on l10.tracker_state, l10.tracker_history from public, anon, authenticated;
grant all on l10.tracker_state to service_role;
grant select, insert on l10.tracker_history to service_role;

-- History is never edited or deleted (the same guard as meeting history).
create trigger tracker_history_no_update_delete before update or delete on l10.tracker_history
  for each row execute function l10.history_append_only();
create trigger tracker_history_no_truncate before truncate on l10.tracker_history
  for each statement execute function l10.history_append_only();

-- Who may read the tracker.
create function l10.tracker_can_read()
returns boolean language sql stable security definer set search_path = ''
as $$ select app.has_role('meeting_leadership') or app.has_role('hub_admin') $$;
revoke all on function l10.tracker_can_read() from public, anon, authenticated;

-- { version, updated_at, data }, or null when nothing is saved yet.
--   42501 no access
create function public.l10_tracker_load()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare r l10.tracker_state;
begin
  if not l10.tracker_can_read() then raise exception 'no access to the tracker' using errcode = '42501'; end if;
  select * into r from l10.tracker_state where id = 'company';
  if not found then return null; end if;
  return jsonb_build_object('version', r.version, 'updated_at', r.updated_at, 'data', r.data);
end;
$$;

-- Save on top of the version you loaded (0 when nothing is saved yet). hub_admin only.
--   22023 not a JSON object / over 1 MB
--   42501 not a hub admin
--   L1001 someone saved first: reload (the other save is untouched)
create function public.l10_tracker_save(p_expected_version integer, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  cur l10.tracker_state;
  new_version integer;
begin
  if not app.has_role('hub_admin') then raise exception 'only a hub admin can edit the tracker' using errcode = '42501'; end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' then
    raise exception 'the tracker document must be a JSON object' using errcode = '22023';
  end if;
  if octet_length(p_data::text) > 1048576 then raise exception 'the tracker document is over 1 MB' using errcode = '22023'; end if;

  select * into cur from l10.tracker_state where id = 'company' for update;
  if not found then
    if p_expected_version <> 0 then raise exception 'stale: nothing is saved yet' using errcode = 'L1001'; end if;
    new_version := 1;
    insert into l10.tracker_state (id, data, version, updated_by) values ('company', p_data, 1, (select auth.uid()));
  else
    if cur.version <> p_expected_version then
      raise exception 'stale: saved version is %, yours is %', cur.version, p_expected_version using errcode = 'L1001';
    end if;
    insert into l10.tracker_history (version, data, saved_at, saved_by) values (cur.version, cur.data, cur.updated_at, cur.updated_by);
    new_version := cur.version + 1;
    update l10.tracker_state set data = p_data, version = new_version, updated_at = now(), updated_by = (select auth.uid())
     where id = 'company';
  end if;
  return jsonb_build_object('version', new_version, 'updated_at', now());
end;
$$;

-- Every version (the current one included), newest first, without the documents. Names come from the hub's own
-- display-name lookup and are never an email.
create function public.l10_tracker_history_list(p_limit integer default 50)
returns table (version integer, saved_at timestamptz, saved_by_name text, is_current boolean)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not l10.tracker_can_read() then raise exception 'no access to the tracker' using errcode = '42501'; end if;
  return query
    select v.version, v.saved_at, case when v.saved_by is null then null else l10.display_name_known(v.saved_by) end, v.is_current
    from (
      select s.version, s.updated_at as saved_at, s.updated_by as saved_by, true as is_current from l10.tracker_state s where s.id = 'company'
      union all
      select h.version, h.saved_at, h.saved_by, false from l10.tracker_history h
    ) v
    order by v.version desc
    limit greatest(1, least(coalesce(p_limit, 50), 200));
end;
$$;

-- One version's document (current or old), or null when there is no such version.
create function public.l10_tracker_history_get(p_version integer)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare d jsonb;
begin
  if not l10.tracker_can_read() then raise exception 'no access to the tracker' using errcode = '42501'; end if;
  select data into d from l10.tracker_state where id = 'company' and version = p_version;
  if d is null then select data into d from l10.tracker_history where version = p_version; end if;
  return d;
end;
$$;

revoke all on function public.l10_tracker_load(), public.l10_tracker_save(integer, jsonb),
  public.l10_tracker_history_list(integer), public.l10_tracker_history_get(integer) from public, anon;
grant execute on function public.l10_tracker_load(), public.l10_tracker_save(integer, jsonb),
  public.l10_tracker_history_list(integer), public.l10_tracker_history_get(integer) to authenticated;
