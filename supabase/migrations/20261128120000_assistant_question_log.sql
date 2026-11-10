-- Leadership Assistant question log: every question asked in the assistant panel, with its answer, saved for the team.
--
-- Who reads: everyone who can use the Hub (any active role). Asked for by the Hub owner: "everyone can read it".
-- Who writes: only the assistant route, through public.assistant_log_question, as the signed-in person who asked
-- (user_id is always auth.uid(), never a value the caller chooses). Nobody can edit or delete a row from the app.
-- Attachments themselves are never stored: only their file names.

create table app.assistant_questions (
  id           bigint generated always as identity primary key,
  asked_at     timestamptz not null default now(),
  user_id      uuid not null,
  -- The asker's name as it was when they asked (profile name, else the name used in meetings, else the email).
  asked_by     text not null,
  question     text not null check (length(question) <= 20000),
  attachments  text[] not null default '{}',
  answer       text check (length(answer) <= 200000),
  outcome      text not null check (outcome in ('answered', 'error', 'stopped')),
  error        text check (length(error) <= 500),
  deep         boolean not null default false,
  model        text check (length(model) <= 60),
  page         text check (length(page) <= 120),
  regenerated  boolean not null default false,
  seconds      numeric(7, 1)
);
create index assistant_questions_asked_at_idx on app.assistant_questions (asked_at desc);
create index assistant_questions_user_idx on app.assistant_questions (user_id, asked_at desc);

alter table app.assistant_questions enable row level security;
alter table app.assistant_questions force row level security;
revoke all on app.assistant_questions from public, anon, authenticated;
grant select on app.assistant_questions to authenticated;
grant all on app.assistant_questions to service_role;

create policy "hub members read the assistant question log" on app.assistant_questions
  for select to authenticated using (
    exists (
      select 1 from app.user_roles ur
      where ur.user_id = (select auth.uid()) and (ur.expires_at is null or ur.expires_at > now())
    )
  );

-- Saves one question and its outcome as the signed-in person. Returns the new row id.
--   28000 not signed in
create function public.assistant_log_question(
  p_question    text,
  p_attachments text[],
  p_answer      text,
  p_outcome     text,
  p_error       text,
  p_deep        boolean,
  p_model       text,
  p_page        text,
  p_regenerated boolean,
  p_seconds     numeric
)
returns bigint
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_name text;
  v_id   bigint;
begin
  if v_user is null then
    raise exception 'not signed in' using errcode = '28000';
  end if;
  select coalesce(
    (select p.display_name from app.profiles p where p.user_id = v_user),
    (select n.name from app.person_names n where n.user_id = v_user order by n.created_at limit 1),
    (select u.email from auth.users u where u.id = v_user),
    'Unknown'
  ) into v_name;

  insert into app.assistant_questions (user_id, asked_by, question, attachments, answer, outcome, error, deep, model, page, regenerated, seconds)
  values (
    v_user,
    left(v_name, 120),
    left(coalesce(p_question, ''), 20000),
    coalesce((select array_agg(left(f.a, 200)) from (select a from unnest(coalesce(p_attachments, '{}')) as a limit 10) f), '{}'),
    left(p_answer, 200000),
    case when p_outcome in ('answered', 'error', 'stopped') then p_outcome else 'error' end,
    left(p_error, 500),
    coalesce(p_deep, false),
    left(p_model, 60),
    left(p_page, 120),
    coalesce(p_regenerated, false),
    case when p_seconds is null then null else least(greatest(p_seconds, 0), 999999) end
  )
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.assistant_log_question(text, text[], text, text, text, boolean, text, text, boolean, numeric) from public, anon;
grant execute on function public.assistant_log_question(text, text[], text, text, text, boolean, text, text, boolean, numeric) to authenticated, service_role;

-- Newest first, paged by id. Runs as the caller, so the read policy above decides who sees rows.
create function public.assistant_list_questions(p_limit integer default 50, p_before bigint default null, p_user uuid default null)
returns setof app.assistant_questions
language sql
stable
security invoker
set search_path = ''
as $$
  select * from app.assistant_questions
  where (p_before is null or id < p_before) and (p_user is null or user_id = p_user)
  order by id desc
  limit least(greatest(coalesce(p_limit, 50), 1), 200)
$$;
revoke all on function public.assistant_list_questions(integer, bigint, uuid) from public, anon;
grant execute on function public.assistant_list_questions(integer, bigint, uuid) to authenticated, service_role;
