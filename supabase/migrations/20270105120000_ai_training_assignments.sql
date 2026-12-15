-- Applied to the Hub's project (infkgacaecdsaidutens) on 15 Dec 2026, with the owner's yes. The roster was then filled once
-- from Ask Sunny's and Ask Bubbles' trackers (people and their Done marks; the owner's yes), as data, not by this file.
-- AI TRAINING -> ASSIGNMENTS in the Hub (Pau, 15 Dec 2026, on the Assignments grid in Ask Sunny / Ask Bubbles: "add
-- it"). The twice-monthly AI assignment tracker those apps have, the Hub's own copy: a roster, and per person and half
-- of a month (the 1st to 15th, the 16th to month end) an editor's mark, Done or More time. The page lays everyone's
-- AI Training submissions over the marks (the Hub's own here, Ask Sunny's and Ask Bubbles' through their review
-- bridges), so approved work reads Done without a click.
--
-- WHO: AI Training editors (ai_training_editor, and hub_admin), the same test as reviewing submissions.
--
-- ADDITIVE ONLY. Two new tables in the ai_training schema, closed to direct access (RLS on, no policies, no grants);
-- everything goes through the functions below.

create table ai_training.assignment_people (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 200),
  group_name text check (group_name is null or length(group_name) <= 100),
  start_date date,
  sort_order integer,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index assignment_people_name_idx on ai_training.assignment_people (lower(btrim(name)));

create table ai_training.assignment_marks (
  person_id uuid not null references ai_training.assignment_people (id) on delete cascade,
  month text not null check (month ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'),
  half smallint not null check (half in (0, 1)),
  state text not null check (state in ('done', 'extended')),
  marked_by uuid references auth.users (id) on delete set null,
  marked_at timestamptz not null default now(),
  primary key (person_id, month, half)
);

alter table ai_training.assignment_people enable row level security;
alter table ai_training.assignment_marks enable row level security;
revoke all on ai_training.assignment_people, ai_training.assignment_marks from public, anon, authenticated;
grant all on ai_training.assignment_people, ai_training.assignment_marks to service_role;

-- The roster, the marks, and who submitted AI Training work in the Hub since p_since (name, status, time). Editors only.
create function public.ai_training_assignments(p_since date) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform ai_training.require_edit();
  return jsonb_build_object(
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'group_name', p.group_name, 'start_date', p.start_date, 'sort_order', p.sort_order) order by p.name)
                        from ai_training.assignment_people p), '[]'::jsonb),
    'marks', coalesce((select jsonb_agg(jsonb_build_object('person_id', m.person_id, 'month', m.month, 'half', m.half, 'state', m.state))
                       from ai_training.assignment_marks m), '[]'::jsonb),
    'submitters', coalesce((select jsonb_agg(jsonb_build_object('userName', s.user_name, 'status', s.status, 'createdAt', s.created_at) order by s.created_at)
                            from (select user_name, status, created_at from ai_training.submissions
                                  where created_at >= coalesce(p_since, '2026-09-30')::timestamptz and btrim(user_name) <> ''
                                  order by created_at limit 2000) s), '[]'::jsonb));
end $$;

-- Adds names (one per entry); names already on the roster, in any case, are skipped. Returns how many were added.
create function public.ai_training_assignment_add(p_names text[], p_group text, p_start date) returns integer language plpgsql security definer set search_path = '' as $$
declare n text; added integer := 0; grp text := nullif(btrim(coalesce(p_group, '')), '');
begin
  perform ai_training.require_edit();
  if p_names is null or cardinality(p_names) = 0 then raise exception 'type at least one name' using errcode = '22023'; end if;
  if cardinality(p_names) > 200 then raise exception 'add at most 200 names at once' using errcode = '22023'; end if;
  if grp is not null and length(grp) > 100 then raise exception 'the group is too long (100 characters at most)' using errcode = '22023'; end if;
  foreach n in array p_names loop
    n := regexp_replace(btrim(coalesce(n, '')), '\s+', ' ', 'g');
    continue when n = '';
    if length(n) > 200 then raise exception 'a name is too long (200 characters at most)' using errcode = '22023'; end if;
    insert into ai_training.assignment_people (name, group_name, start_date, created_by)
    values (n, grp, p_start, (select auth.uid()))
    on conflict ((lower(btrim(name)))) do nothing;
    if found then added := added + 1; end if;
  end loop;
  if added = 0 then raise exception 'those names are already on the roster' using errcode = '22023'; end if;
  return added;
end $$;

-- Removes a person and their marks.
create function public.ai_training_assignment_remove(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform ai_training.require_edit();
  delete from ai_training.assignment_people where id = p_id;
  if not found then raise exception 'that person is no longer on the roster' using errcode = 'P0002'; end if;
end $$;

-- Sets a half's mark: 'done', 'extended' (More time), or null to clear it.
create function public.ai_training_assignment_mark(p_person uuid, p_month text, p_half integer, p_state text) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform ai_training.require_edit();
  if p_month is null or p_month !~ '^20[0-9]{2}-(0[1-9]|1[0-2])$' then raise exception 'unknown month' using errcode = '22023'; end if;
  if p_half is null or p_half not in (0, 1) then raise exception 'unknown half of the month' using errcode = '22023'; end if;
  if p_state is not null and p_state not in ('done', 'extended') then raise exception 'unknown mark' using errcode = '22023'; end if;
  if not exists (select 1 from ai_training.assignment_people where id = p_person) then raise exception 'that person is no longer on the roster' using errcode = 'P0002'; end if;
  if p_state is null then
    delete from ai_training.assignment_marks where person_id = p_person and month = p_month and half = p_half;
  else
    insert into ai_training.assignment_marks (person_id, month, half, state, marked_by)
    values (p_person, p_month, p_half, p_state, (select auth.uid()))
    on conflict (person_id, month, half) do update set state = excluded.state, marked_by = excluded.marked_by, marked_at = now();
  end if;
end $$;

do $$
declare f text;
begin
  foreach f in array array['ai_training_assignments(date)', 'ai_training_assignment_add(text[], text, date)',
                           'ai_training_assignment_remove(uuid)', 'ai_training_assignment_mark(uuid, text, integer, text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
