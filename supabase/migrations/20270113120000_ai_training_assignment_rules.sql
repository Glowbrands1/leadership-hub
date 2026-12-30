-- Applied to the Hub's project (infkgacaecdsaidutens) on 29 Dec 2026 (UTC), run by the owner, before the code that uses it was deployed.
-- AI TRAINING -> ASSIGNMENTS (AI Training reviewer, 29 Dec 2026, on the monthly grid):
--
--  1. "Track extensions under More time: date requested, new due date and who approved it": three columns beside a mark.
--  2. "Create a weekly tracker": a person's cadence (each half of a month, or each week, Monday to Sunday), the weekly
--     marks, and a week as the period a submission is for.
--  3. "Prevent accidental changes with a confirmation and a change history": every change to the roster, the marks and
--     the chosen periods is written down by triggers, so no way of changing them goes unrecorded.
--
-- ADDITIVE. New columns and two new tables, both closed to direct access. ai_training_assignment_period gains p_week
-- (only the undeployed code called it); the other functions are replaced to return more, or are new.

alter table ai_training.assignment_people add column cadence text not null default 'half' check (cadence in ('half', 'week'));

alter table ai_training.assignment_marks
  add column requested_on date,
  add column due_on date,
  add column approved_by text check (length(approved_by) <= 120);

create table ai_training.assignment_week_marks (
  person_id uuid not null references ai_training.assignment_people (id) on delete cascade,
  week date not null check (extract(isodow from week) = 1),
  state text not null check (state in ('done', 'extended')),
  requested_on date,
  due_on date,
  approved_by text check (length(approved_by) <= 120),
  marked_by uuid references auth.users (id) on delete set null,
  marked_at timestamptz not null default now(),
  primary key (person_id, week)
);

alter table ai_training.assignment_periods
  alter column month drop not null,
  alter column half drop not null,
  add column week date check (extract(isodow from week) = 1),
  add constraint assignment_periods_one_period check ((month is not null and half is not null and week is null) or (month is null and half is null and week is not null));

-- No foreign key to the person: a removed person's history stays.
create table ai_training.assignment_changes (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  by_id uuid references auth.users (id) on delete set null,
  by_name text,
  what text not null check (what in ('mark', 'period', 'person')),
  person_id uuid,
  person_name text,
  submission_id uuid,
  month text,
  half smallint,
  week date,
  before jsonb,
  after jsonb
);
create index assignment_changes_at_idx on ai_training.assignment_changes (at desc);

alter table ai_training.assignment_week_marks enable row level security;
alter table ai_training.assignment_changes enable row level security;
revoke all on ai_training.assignment_week_marks, ai_training.assignment_changes from public, anon, authenticated;
grant all on ai_training.assignment_week_marks to service_role;
grant select on ai_training.assignment_changes to service_role;

create function ai_training.assignment_changed() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  o jsonb := case when tg_op = 'INSERT' then null else to_jsonb(old) end;
  n jsonb := case when tg_op = 'DELETE' then null else to_jsonb(new) end;
  r jsonb := coalesce(n, o);
  keep text[];
  kind text;
  who uuid := (select auth.uid());
  p uuid;
  p_name text;
begin
  if tg_table_name = 'assignment_people' then
    kind := 'person'; keep := array['name', 'group_name', 'start_date', 'cadence']; p := (r ->> 'id')::uuid; p_name := r ->> 'name';
  elsif tg_table_name = 'assignment_periods' then
    kind := 'period'; keep := array['app', 'month', 'half', 'week'];
  else
    kind := 'mark'; keep := array['state', 'requested_on', 'due_on', 'approved_by']; p := (r ->> 'person_id')::uuid;
    select name into p_name from ai_training.assignment_people where id = p;
    -- The person is being removed: their own row says so, with the marks that went with them.
    if p_name is null then return null; end if;
  end if;
  o := (select jsonb_object_agg(k, o -> k) from unnest(keep) k where o is not null);
  n := (select jsonb_object_agg(k, n -> k) from unnest(keep) k where n is not null);
  if o is not distinct from n then return null; end if;
  insert into ai_training.assignment_changes (by_id, by_name, what, person_id, person_name, submission_id, month, half, week, before, after)
  values (who, case when who is null then null else ai_training.name_of(who) end, kind, p, p_name, (r ->> 'submission_id')::uuid,
          case when kind = 'mark' then r ->> 'month' end, case when kind = 'mark' then (r ->> 'half')::smallint end, case when kind = 'mark' then (r ->> 'week')::date end, o, n);
  return null;
end $$;

-- A removal keeps the marks that went with the person, so it can be put back.
create function ai_training.assignment_person_removed() returns trigger language plpgsql security definer set search_path = '' as $$
declare who uuid := (select auth.uid());
begin
  insert into ai_training.assignment_changes (by_id, by_name, what, person_id, person_name, before, after)
  values (who, case when who is null then null else ai_training.name_of(who) end, 'person', old.id, old.name,
          to_jsonb(old) || jsonb_build_object(
            'marks', coalesce((select jsonb_agg(to_jsonb(m)) from ai_training.assignment_marks m where m.person_id = old.id), '[]'::jsonb),
            'week_marks', coalesce((select jsonb_agg(to_jsonb(w)) from ai_training.assignment_week_marks w where w.person_id = old.id), '[]'::jsonb)),
          null);
  return old;
end $$;
revoke all on function ai_training.assignment_changed() from public, anon, authenticated;
revoke all on function ai_training.assignment_person_removed() from public, anon, authenticated;

create trigger assignment_people_changed after insert or update on ai_training.assignment_people for each row execute function ai_training.assignment_changed();
create trigger assignment_people_removed before delete on ai_training.assignment_people for each row execute function ai_training.assignment_person_removed();
create trigger assignment_marks_changed after insert or update or delete on ai_training.assignment_marks for each row execute function ai_training.assignment_changed();
create trigger assignment_week_marks_changed after insert or update or delete on ai_training.assignment_week_marks for each row execute function ai_training.assignment_changed();
create trigger assignment_periods_changed after insert or update or delete on ai_training.assignment_periods for each row execute function ai_training.assignment_changed();

create or replace function ai_training.assignment_roster() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'group_name', p.group_name, 'start_date', p.start_date, 'sort_order', p.sort_order, 'cadence', p.cadence) order by p.name)
                        from ai_training.assignment_people p), '[]'::jsonb),
    'marks', coalesce((select jsonb_agg(jsonb_build_object('person_id', m.person_id, 'month', m.month, 'half', m.half, 'state', m.state, 'requested_on', m.requested_on, 'due_on', m.due_on, 'approved_by', m.approved_by))
                       from ai_training.assignment_marks m), '[]'::jsonb),
    'week_marks', coalesce((select jsonb_agg(jsonb_build_object('person_id', w.person_id, 'week', w.week, 'state', w.state, 'requested_on', w.requested_on, 'due_on', w.due_on, 'approved_by', w.approved_by))
                            from ai_training.assignment_week_marks w), '[]'::jsonb),
    'periods', coalesce((select jsonb_agg(jsonb_build_object('submission_id', d.submission_id, 'month', d.month, 'half', d.half, 'week', d.week))
                         from ai_training.assignment_periods d), '[]'::jsonb))
$$;

-- The latest 300 changes go to the Hub's editors only, never to the other apps.
create or replace function public.ai_training_assignments(p_since date) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform ai_training.require_edit();
  return ai_training.assignment_roster() || jsonb_build_object(
    'submitters', public.ai_training_submitters(coalesce(p_since, '2026-09-30')),
    'changes', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'at', c.at, 'by_name', c.by_name, 'what', c.what, 'person_id', c.person_id, 'person_name', c.person_name, 'submission_id', c.submission_id,
                                                             'month', c.month, 'half', c.half, 'week', c.week, 'before', c.before, 'after', c.after) order by c.id desc)
                         from (select * from ai_training.assignment_changes order by id desc limit 300) c), '[]'::jsonb));
end $$;

-- Which period: exactly one of a half of a month, or a week (its Monday).
create function ai_training.check_assignment_period(p_month text, p_half integer, p_week date) returns void language plpgsql immutable set search_path = '' as $$
begin
  if p_week is not null then
    if p_month is not null or p_half is not null then raise exception 'choose a week or a half of a month, not both' using errcode = '22023'; end if;
    if extract(isodow from p_week) <> 1 or p_week < '2026-09-28' then raise exception 'unknown week' using errcode = '22023'; end if;
    return;
  end if;
  if p_month is null or p_month !~ '^20[0-9]{2}-(0[1-9]|1[0-2])$' or p_month < '2026-10' then raise exception 'unknown month' using errcode = '22023'; end if;
  if p_half is null or p_half not in (0, 1) then raise exception 'unknown half of the month' using errcode = '22023'; end if;
end $$;
revoke all on function ai_training.check_assignment_period(text, integer, date) from public, anon, authenticated;

drop function public.ai_training_assignment_period(text, uuid, text, integer);
create function public.ai_training_assignment_period(p_app text, p_submission uuid, p_month text, p_half integer, p_week date) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform ai_training.require_edit();
  if p_app is null or p_app not in ('hub', 'sunny', 'bubbles') then raise exception 'unknown app' using errcode = '22023'; end if;
  if p_submission is null then raise exception 'unknown submission' using errcode = '22023'; end if;
  perform ai_training.check_assignment_period(p_month, p_half, p_week);
  if p_app = 'hub' and not exists (select 1 from ai_training.submissions where id = p_submission) then
    raise exception 'that submission no longer exists' using errcode = 'P0002';
  end if;
  insert into ai_training.assignment_periods (submission_id, app, month, half, week, set_by)
  values (p_submission, p_app, p_month, p_half, p_week, (select auth.uid()))
  on conflict (submission_id) do update set app = excluded.app, month = excluded.month, half = excluded.half, week = excluded.week, set_by = excluded.set_by, set_at = now();
end $$;

-- Sets one period's mark. 'done' keeps an extension already recorded; 'extended' needs the day it was asked for and the
-- new due date, after the period ends, and says who approved it (the editor themself when left blank); null clears both.
create function public.ai_training_assignment_set(p_person uuid, p_month text, p_half integer, p_week date, p_state text, p_requested date, p_due date, p_approved_by text) returns void language plpgsql security definer set search_path = '' as $$
declare
  who uuid := (select auth.uid());
  approver text := nullif(btrim(coalesce(p_approved_by, '')), '');
  last_day date;
  runs text;
begin
  perform ai_training.require_edit();
  perform ai_training.check_assignment_period(p_month, p_half, p_week);
  if p_state is not null and p_state not in ('done', 'extended') then raise exception 'unknown mark' using errcode = '22023'; end if;
  select cadence into runs from ai_training.assignment_people where id = p_person;
  if runs is null then raise exception 'that person is no longer on the roster' using errcode = 'P0002'; end if;
  if (runs = 'week') <> (p_week is not null) then raise exception 'that person''s assignments changed between weekly and twice a month; refresh the page' using errcode = '22023'; end if;
  if p_state = 'extended' then
    last_day := case when p_week is not null then p_week + 6
                     when p_half = 0 then to_date(p_month || '-15', 'YYYY-MM-DD')
                     else (to_date(p_month || '-01', 'YYYY-MM-DD') + interval '1 month - 1 day')::date end;
    if p_requested is null then raise exception 'choose the day the extra time was requested' using errcode = '22023'; end if;
    if p_due is null or p_due <= last_day then raise exception 'the new due date must be after the original one' using errcode = '22023'; end if;
    if p_due > last_day + 366 then raise exception 'the new due date is too far away' using errcode = '22023'; end if;
    if length(approver) > 120 then raise exception 'the approver''s name is too long (120 characters at most)' using errcode = '22023'; end if;
    approver := coalesce(approver, ai_training.name_of(who));
  end if;

  if p_state is null then
    if p_week is not null then delete from ai_training.assignment_week_marks where person_id = p_person and week = p_week;
    else delete from ai_training.assignment_marks where person_id = p_person and month = p_month and half = p_half; end if;
  elsif p_state = 'done' then
    if p_week is not null then
      insert into ai_training.assignment_week_marks (person_id, week, state, marked_by) values (p_person, p_week, 'done', who)
      on conflict (person_id, week) do update set state = 'done', marked_by = who, marked_at = now();
    else
      insert into ai_training.assignment_marks (person_id, month, half, state, marked_by) values (p_person, p_month, p_half, 'done', who)
      on conflict (person_id, month, half) do update set state = 'done', marked_by = who, marked_at = now();
    end if;
  elsif p_week is not null then
    insert into ai_training.assignment_week_marks (person_id, week, state, requested_on, due_on, approved_by, marked_by) values (p_person, p_week, 'extended', p_requested, p_due, approver, who)
    on conflict (person_id, week) do update set state = 'extended', requested_on = p_requested, due_on = p_due, approved_by = approver, marked_by = who, marked_at = now();
  else
    insert into ai_training.assignment_marks (person_id, month, half, state, requested_on, due_on, approved_by, marked_by) values (p_person, p_month, p_half, 'extended', p_requested, p_due, approver, who)
    on conflict (person_id, month, half) do update set state = 'extended', requested_on = p_requested, due_on = p_due, approved_by = approver, marked_by = who, marked_at = now();
  end if;
end $$;

-- How often a person has an assignment, and when they started. Marks made under the other cadence are kept, unseen.
create function public.ai_training_assignment_person(p_id uuid, p_cadence text, p_start date) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform ai_training.require_edit();
  if p_cadence is null or p_cadence not in ('half', 'week') then raise exception 'choose twice a month or weekly' using errcode = '22023'; end if;
  update ai_training.assignment_people set cadence = p_cadence, start_date = p_start where id = p_id;
  if not found then raise exception 'that person is no longer on the roster' using errcode = 'P0002'; end if;
end $$;

do $$
declare f text;
begin
  foreach f in array array['ai_training_assignment_period(text, uuid, text, integer, date)', 'ai_training_assignment_person(uuid, text, date)',
                           'ai_training_assignment_set(uuid, text, integer, date, text, date, date, text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
