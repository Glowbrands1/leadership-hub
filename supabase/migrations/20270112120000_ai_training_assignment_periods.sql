-- Applied to the Hub's project (infkgacaecdsaidutens) on 29 Dec 2026 (UTC), with the owner's yes, before the code that uses it was deployed.
-- AI TRAINING -> ASSIGNMENTS (Pau, 28 Dec 2026): work sent on the 16th for the 1st to 15th read Missing for the period it
-- was for; it "should be done (late)". And one roster for all three apps, kept here.
--
--  1. The period (month and half) a reviewer says a submission is for, wherever it was submitted (Hub, Ask Sunny, Ask
--     Bubbles). Absent, the tracker works it out from the day it was sent, as before.
--  2. Each submission's id beside its name, status and time, so the period can be matched to it.
--  3. The roster, marks and periods for Ask Sunny's and Ask Bubbles' own Assignments tabs, for the service role only
--     (/api/ai-training/submitters, after the shared review key matched).
--
-- ADDITIVE. One new table, closed to direct access; two functions replaced to return more; two new functions.

create table ai_training.assignment_periods (
  submission_id uuid primary key,
  app text not null check (app in ('hub', 'sunny', 'bubbles')),
  month text not null check (month ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'),
  half smallint not null check (half in (0, 1)),
  set_by uuid references auth.users (id) on delete set null,
  set_at timestamptz not null default now()
);
alter table ai_training.assignment_periods enable row level security;
revoke all on ai_training.assignment_periods from public, anon, authenticated;
grant all on ai_training.assignment_periods to service_role;

-- Not callable by anyone but the functions below (they run as the owner).
create function ai_training.assignment_roster() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'group_name', p.group_name, 'start_date', p.start_date, 'sort_order', p.sort_order) order by p.name)
                        from ai_training.assignment_people p), '[]'::jsonb),
    'marks', coalesce((select jsonb_agg(jsonb_build_object('person_id', m.person_id, 'month', m.month, 'half', m.half, 'state', m.state))
                       from ai_training.assignment_marks m), '[]'::jsonb),
    'periods', coalesce((select jsonb_agg(jsonb_build_object('submission_id', d.submission_id, 'month', d.month, 'half', d.half))
                         from ai_training.assignment_periods d), '[]'::jsonb))
$$;
revoke all on function ai_training.assignment_roster() from public, anon, authenticated;

create or replace function public.ai_training_submitters(p_since date) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'userName', s.user_name, 'status', s.status, 'createdAt', s.created_at) order by s.created_at), '[]'::jsonb)
  from (
    select id, user_name, status, created_at from ai_training.submissions
    where created_at >= p_since::timestamptz and btrim(user_name) <> ''
    order by created_at
    limit 2000
  ) s
$$;

create or replace function public.ai_training_assignments(p_since date) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform ai_training.require_edit();
  return ai_training.assignment_roster() || jsonb_build_object('submitters', public.ai_training_submitters(coalesce(p_since, '2026-09-30')));
end $$;

create function public.ai_training_assignment_roster() returns jsonb language sql stable security definer set search_path = '' as $$
  select ai_training.assignment_roster()
$$;
revoke all on function public.ai_training_assignment_roster() from public, anon, authenticated;
grant execute on function public.ai_training_assignment_roster() to service_role;

-- An editor says which period a submission is for. The Hub cannot check an id that lives in Ask Sunny or Ask Bubbles;
-- an id that matches nothing changes nothing on the tracker.
create function public.ai_training_assignment_period(p_app text, p_submission uuid, p_month text, p_half integer) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform ai_training.require_edit();
  if p_app is null or p_app not in ('hub', 'sunny', 'bubbles') then raise exception 'unknown app' using errcode = '22023'; end if;
  if p_submission is null then raise exception 'unknown submission' using errcode = '22023'; end if;
  if p_month is null or p_month !~ '^20[0-9]{2}-(0[1-9]|1[0-2])$' or p_month < '2026-10' then raise exception 'unknown month' using errcode = '22023'; end if;
  if p_half is null or p_half not in (0, 1) then raise exception 'unknown half of the month' using errcode = '22023'; end if;
  if p_app = 'hub' and not exists (select 1 from ai_training.submissions where id = p_submission) then
    raise exception 'that submission no longer exists' using errcode = 'P0002';
  end if;
  insert into ai_training.assignment_periods (submission_id, app, month, half, set_by)
  values (p_submission, p_app, p_month, p_half, (select auth.uid()))
  on conflict (submission_id) do update set app = excluded.app, month = excluded.month, half = excluded.half, set_by = excluded.set_by, set_at = now();
end $$;
revoke all on function public.ai_training_assignment_period(text, uuid, text, integer) from public, anon;
grant execute on function public.ai_training_assignment_period(text, uuid, text, integer) to authenticated;
