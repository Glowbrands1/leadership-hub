-- L10 meetings (carried over from the Lovable L10 app).
--
-- One meeting_state document per meeting (the same shape the Lovable app used, so the
-- live export can be loaded as it is), plus one recap row per meeting held.
-- Access is by role: meeting_<key> (hub_admin implies all). The l10 schema is not
-- exposed through the Data API; the page goes through the public.l10_* functions.

insert into app.roles (role, description) values
  ('meeting_leadership',  'Attends and edits the Leadership L10.'),
  ('meeting_stc_dm',      'Attends and edits the STC District Managers L10.'),
  ('meeting_bcs_dm',      'Attends and edits the BCS District Managers L10.'),
  ('meeting_bcs_gm',      'Attends and edits the BCS General Managers L10.'),
  ('meeting_maintenance', 'Attends and edits the Maintenance L10.')
on conflict (role) do nothing;

create schema if not exists l10;
revoke all on schema l10 from public, anon, authenticated;
grant usage on schema l10 to authenticated, service_role;

create table l10.meetings (
  key         text primary key check (key ~ '^[a-z][a-z-]*$'),
  name        text not null,
  team        text not null,
  cadence     text not null,
  description text not null default ''
);

insert into l10.meetings (key, name, team, cadence, description) values
  ('leadership',  'Leadership L10',  'Executive Team',         'Mondays · 90 min',    'Vision, scorecard, rocks, and top-priority issues for the leadership team.'),
  ('stc-dm',      'STC DM L10',      'STC District Managers',  'Tuesdays · 90 min',   'STC district operations, staffing, and regional priorities.'),
  ('bcs-dm',      'BCS DM L10',      'BCS District Managers',  'Tuesdays · 90 min',   'BCS district operations, staffing, and regional priorities.'),
  ('bcs-gm',      'BCS GM L10',      'BCS General Managers',   'Wednesdays · 60 min', 'BCS GM-level performance, escalations, and store priorities.'),
  ('maintenance', 'Maintenance L10', 'Maintenance Crew',       'Thursdays · 60 min',  'Preventive maintenance, work orders, and equipment health.');

create table l10.meeting_state (
  meeting_key text primary key references l10.meetings (key),
  data        jsonb not null default '{}'::jsonb,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references auth.users (id) on delete set null
);

create table l10.meeting_recaps (
  id               uuid primary key default gen_random_uuid(),
  meeting_key      text not null references l10.meetings (key),
  session_id       text not null,
  held_at          timestamptz not null default now(),
  rating_avg       numeric,
  attendee_count   integer not null default 0,
  duration_seconds integer not null default 0,
  cascade          text,
  open_todos       jsonb not null default '[]'::jsonb,
  resolved_issues  jsonb not null default '[]'::jsonb,
  created_by       uuid references auth.users (id) on delete set null,
  unique (meeting_key, session_id)
);
create index l10_recaps_key_held_idx on l10.meeting_recaps (meeting_key, held_at desc);

alter table l10.meetings enable row level security;
alter table l10.meeting_state enable row level security;
alter table l10.meeting_recaps enable row level security;

revoke all on all tables in schema l10 from public, anon, authenticated;
grant select on l10.meetings, l10.meeting_state, l10.meeting_recaps to authenticated;
grant all on all tables in schema l10 to service_role;

-- "meeting_" + meeting key with dashes as underscores, e.g. bcs-dm -> meeting_bcs_dm.
create function l10.role_for(meeting_key text)
returns text language sql immutable set search_path = ''
as $$ select 'meeting_' || replace(meeting_key, '-', '_') $$;

create policy "see the meetings you may attend" on l10.meetings
  for select to authenticated using ((select app.has_role(l10.role_for(key))));
create policy "read your meeting state" on l10.meeting_state
  for select to authenticated using ((select app.has_role(l10.role_for(meeting_key))));
create policy "read your meeting recaps" on l10.meeting_recaps
  for select to authenticated using ((select app.has_role(l10.role_for(meeting_key))));

-- Meetings the signed-in person may attend.
create function public.l10_my_meetings()
returns setof l10.meetings
language sql stable security invoker set search_path = ''
as $$ select * from l10.meetings order by key $$;

-- One meeting's saved state (null when nothing is saved yet or no access).
create function public.l10_load_meeting(p_meeting_key text)
returns jsonb
language sql stable security invoker set search_path = ''
as $$ select data from l10.meeting_state where meeting_key = p_meeting_key $$;

-- Save one meeting's state. Refuses people without the meeting's role (42501).
create function public.l10_save_meeting(p_meeting_key text, p_data jsonb)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from l10.meetings where key = p_meeting_key) then
    raise exception 'unknown meeting' using errcode = '22023';
  end if;
  if not app.has_role(l10.role_for(p_meeting_key)) then
    raise exception 'no access to this meeting' using errcode = '42501';
  end if;
  insert into l10.meeting_state (meeting_key, data, updated_by)
  values (p_meeting_key, p_data, (select auth.uid()))
  on conflict (meeting_key) do update
    set data = excluded.data, updated_at = now(), updated_by = excluded.updated_by;
end;
$$;

revoke all on function public.l10_my_meetings(), public.l10_load_meeting(text), public.l10_save_meeting(text, jsonb) from public, anon;
grant execute on function public.l10_my_meetings(), public.l10_load_meeting(text), public.l10_save_meeting(text, jsonb) to authenticated;
