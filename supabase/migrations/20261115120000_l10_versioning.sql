-- DRAFT, not applied to any project. L10 saves: version check, history, size limit.
--
-- Before: l10_save_meeting overwrote the whole document, last writer wins, so two
-- people editing during a live meeting silently overwrote each other.
-- After: every save names the version it was based on. A stale save is refused (L1001)
-- and nothing is lost; every replaced version is kept in l10.meeting_state_history.

alter table l10.meeting_state add column version integer not null default 1;

create table l10.meeting_state_history (
  id          bigint generated always as identity primary key,
  meeting_key text not null references l10.meetings (key),
  version     integer not null,
  data        jsonb not null,
  saved_at    timestamptz not null,
  -- Plain uuid, not a foreign key: history is append-only, so a cascade that nulls this
  -- column when an auth user is deleted would be blocked and make the delete fail.
  saved_by    uuid,
  unique (meeting_key, version)
);

alter table l10.meeting_state_history enable row level security;
revoke all on l10.meeting_state_history from public, anon, authenticated;
grant select on l10.meeting_state_history to authenticated;
grant all on l10.meeting_state_history to service_role;
create policy "read your meeting history" on l10.meeting_state_history
  for select to authenticated using ((select app.has_role(l10.role_for(meeting_key))));

-- History is never edited or deleted.
create function l10.history_append_only()
returns trigger language plpgsql set search_path = ''
as $$ begin raise exception 'L10 history is append-only' using errcode = '55000'; end; $$;
create trigger history_no_update_delete before update or delete on l10.meeting_state_history
  for each row execute function l10.history_append_only();
create trigger history_no_truncate before truncate on l10.meeting_state_history
  for each statement execute function l10.history_append_only();
revoke update, delete, truncate on l10.meeting_state_history from service_role;
revoke execute on function l10.history_append_only() from public, anon, authenticated;

-- Replaces the unversioned functions from 20261114120000.
drop function public.l10_load_meeting(text);
drop function public.l10_save_meeting(text, jsonb);

-- { version, updated_at, data } for one meeting, or null (nothing saved yet / no access).
create function public.l10_load_meeting(p_meeting_key text)
returns jsonb
language sql stable security invoker set search_path = ''
as $$
  select jsonb_build_object('version', version, 'updated_at', updated_at, 'data', data)
  from l10.meeting_state where meeting_key = p_meeting_key
$$;

-- Save on top of the version you loaded (0 when nothing is saved yet).
--   22023 unknown meeting or a document that is not a JSON object / is over 1 MB
--   42501 no access to this meeting
--   L1001 someone saved first: reload and merge (the other save is untouched).
--         A custom code on purpose: 40001 (serialization failure) can be retried
--         automatically by some clients, which would just fail the same way again.
create function public.l10_save_meeting(p_meeting_key text, p_expected_version integer, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  current_row l10.meeting_state;
  new_version integer;
begin
  if not exists (select 1 from l10.meetings where key = p_meeting_key) then
    raise exception 'unknown meeting' using errcode = '22023';
  end if;
  if not app.has_role(l10.role_for(p_meeting_key)) then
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
    insert into l10.meeting_state (meeting_key, data, version, updated_by)
    values (p_meeting_key, p_data, 1, (select auth.uid()));
  else
    if current_row.version <> p_expected_version then
      raise exception 'stale: saved version is %, yours is %', current_row.version, p_expected_version
        using errcode = 'L1001';
    end if;
    insert into l10.meeting_state_history (meeting_key, version, data, saved_at, saved_by)
    values (current_row.meeting_key, current_row.version, current_row.data, current_row.updated_at, current_row.updated_by);
    new_version := current_row.version + 1;
    update l10.meeting_state
       set data = p_data, version = new_version, updated_at = now(), updated_by = (select auth.uid())
     where meeting_key = p_meeting_key;
  end if;

  return jsonb_build_object('version', new_version, 'updated_at', now());
end;
$$;

-- Earlier versions of one meeting (newest first), without their documents.
create function public.l10_meeting_history(p_meeting_key text)
returns table (version integer, saved_at timestamptz, saved_by uuid)
language sql stable security invoker set search_path = ''
as $$
  select h.version, h.saved_at, h.saved_by from l10.meeting_state_history h
  where h.meeting_key = p_meeting_key order by h.version desc
$$;

revoke all on function public.l10_load_meeting(text), public.l10_save_meeting(text, integer, jsonb),
  public.l10_meeting_history(text) from public, anon;
grant execute on function public.l10_load_meeting(text), public.l10_save_meeting(text, integer, jsonb),
  public.l10_meeting_history(text) to authenticated;
