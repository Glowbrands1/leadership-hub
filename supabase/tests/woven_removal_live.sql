-- What the live database runs since 30 Dec 2026 (woven_disabled_hub_removal; applied there, not a file in this repo), with the
-- leaders' emails replaced by an invented one. Tests only.
-- Reversible removal of people disabled by the Woven sync from Leadership Hub meetings.
create table if not exists l10.woven_account_status (
  source text not null check (source in ('ask_sunny','ask_bubbles')),
  email text not null,
  display_name text,
  app_status text not null,
  woven_linked boolean not null default false,
  woven_status text,
  refreshed_at timestamptz not null default now(),
  primary key (source, email)
);
comment on table l10.woven_account_status is 'Snapshot of Ask Sunny / Ask Bubbles account status from the Woven sync. Refreshed by public.hub_woven_status_receive.';

create table if not exists l10.woven_status_refresh (
  source text primary key,
  refreshed_at timestamptz not null,
  row_count integer not null
);

create table if not exists l10.woven_hub_removals (
  id bigserial primary key,
  user_id uuid,
  email text not null,
  display_name text,
  kind text not null check (kind in ('seat','role','attendee_removal')),
  meeting_key text,
  name text,
  role text,
  payload jsonb,
  reason text not null,
  source text,
  removed_at timestamptz not null default now(),
  restored_at timestamptz
);
comment on table l10.woven_hub_removals is 'Archive of Hub seats, roles and attendee removals taken away because the person was disabled by the Woven sync. Restored automatically when they are re-enabled.';

create table if not exists l10.woven_removal_runs (
  id bigserial primary key,
  ran_at timestamptz not null default now(),
  dry_run boolean not null,
  result jsonb not null
);

alter table l10.woven_account_status enable row level security;
alter table l10.woven_status_refresh enable row level security;
alter table l10.woven_hub_removals enable row level security;
alter table l10.woven_removal_runs enable row level security;
revoke all on l10.woven_account_status, l10.woven_status_refresh, l10.woven_hub_removals, l10.woven_removal_runs from public, anon, authenticated;

-- Which Hub user an email belongs to (sign-in email or a known alias).
create or replace function l10.woven_users_for_email(p_email text)
returns table(user_id uuid)
language sql stable security definer set search_path = '' as $$
  select u.id from auth.users u where lower(u.email) = lower(btrim(p_email))
  union
  select a.user_id from app.user_email_aliases a where lower(a.email) = lower(btrim(p_email))
$$;

create or replace function l10.woven_removal_plan()
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_stale text[];
  v_disabled jsonb;
  v_ambiguous jsonb;
  v_leaders jsonb;
  v_people jsonb;
begin
  select array_agg(s) into v_stale
  from unnest(array['ask_sunny','ask_bubbles']) s
  where not exists (select 1 from l10.woven_status_refresh r where r.source = s and r.refreshed_at > now() - interval '36 hours');

  with per_email as (
    select lower(email) email,
           bool_or(app_status = 'disabled' and woven_linked) any_disabled,
           bool_or(app_status <> 'disabled') any_enabled,
           string_agg(distinct source, '+') sources,
           max(display_name) display_name
    from l10.woven_account_status
    group by 1
  ), dis as (
    select * from per_email where any_disabled and not any_enabled
  ), matched as (
    select d.email, d.sources, d.display_name,
           (select count(*) from l10.woven_users_for_email(d.email)) n_users,
           (select m.user_id from l10.woven_users_for_email(d.email) m limit 1) user_id
    from dis d
  )
  select
    coalesce(jsonb_agg(jsonb_build_object('email', m.email, 'sources', m.sources, 'user_id', m.user_id,
        'hub_name', p.display_name,
        'seats', (select coalesce(jsonb_agg(mm.meeting_key || ':' || mm.name), '[]'::jsonb) from l10.meeting_members mm
                  where m.user_id is not null and (lower(btrim(mm.name)) = lower(btrim(p.display_name))
                     or exists (select 1 from app.person_names pn where pn.user_id = m.user_id and pn.name_key = lower(btrim(mm.name))))),
        'roles', (select coalesce(jsonb_agg(r.role), '[]'::jsonb) from app.user_roles r where r.user_id = m.user_id),
        'state_attendee', (select coalesce(jsonb_agg(s.meeting_key || ':' || (a->>'name')), '[]'::jsonb) from l10.meeting_state s
                  cross join lateral jsonb_array_elements(case when jsonb_typeof(s.data->'attendees') = 'array' then s.data->'attendees' else '[]'::jsonb end) a
                  where m.user_id is not null and (lower(btrim(a->>'name')) = lower(btrim(p.display_name))
                     or exists (select 1 from app.person_names pn where pn.user_id = m.user_id and pn.name_key = lower(btrim(a->>'name')))))
      ) order by m.email), '[]'::jsonb),
    coalesce(jsonb_agg(m.email) filter (where m.n_users > 1), '[]'::jsonb),
    coalesce(jsonb_agg(m.email) filter (where m.user_id is not null and (
        exists (select 1 from app.user_roles r where r.user_id = m.user_id and r.role = 'hub_admin')
        or lower(m.email) in ('leader@example.test'))), '[]'::jsonb)
  into v_disabled, v_ambiguous, v_leaders
  from matched m left join app.profiles p on p.user_id = m.user_id;

  return jsonb_build_object('stale_sources', to_jsonb(coalesce(v_stale, '{}')), 'disabled', v_disabled,
                            'ambiguous', v_ambiguous, 'leaders', v_leaders);
end;
$$;

create or replace function l10.apply_woven_disabled_removals(p_dry_run boolean default true)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  plan jsonb;
  person jsonb;
  v_uid uuid;
  v_affected int := 0;
  v_removed jsonb := '[]'::jsonb;
  v_restored jsonb := '[]'::jsonb;
  v_blocked text := null;
  rec record;
  v_result jsonb;
  v_disabled_users uuid[];
begin
  plan := l10.woven_removal_plan();

  if jsonb_array_length(plan->'stale_sources') > 0 then
    v_blocked := 'status snapshot is missing or older than 36 hours for: ' || (plan->'stale_sources')::text;
  elsif jsonb_array_length(plan->'ambiguous') > 0 then
    v_blocked := 'ambiguous email match: ' || (plan->'ambiguous')::text;
  elsif jsonb_array_length(plan->'leaders') > 0 then
    v_blocked := 'a leader or Hub admin is in the disabled list: ' || (plan->'leaders')::text;
  end if;

  select coalesce(array_agg((d->>'user_id')::uuid), '{}') into v_disabled_users
  from jsonb_array_elements(plan->'disabled') d where d->>'user_id' is not null;

  -- People who would change now: disabled and still holding a seat, a role, or an unhidden attendee entry.
  for person in select * from jsonb_array_elements(plan->'disabled') loop
    if person->>'user_id' is null then continue; end if;
    if jsonb_array_length(person->'seats') > 0 or jsonb_array_length(person->'roles') > 0
       or exists (
         select 1 from l10.meeting_state s
         cross join lateral jsonb_array_elements(case when jsonb_typeof(s.data->'attendees') = 'array' then s.data->'attendees' else '[]'::jsonb end) a
         join app.profiles p on p.user_id = (person->>'user_id')::uuid
         where (lower(btrim(a->>'name')) = lower(btrim(p.display_name))
                or exists (select 1 from app.person_names pn where pn.user_id = p.user_id and pn.name_key = lower(btrim(a->>'name'))))
           and not exists (select 1 from l10.attendee_removals ar where ar.meeting_key = s.meeting_key and ar.name = a->>'name')
           and not exists (select 1 from l10.meeting_members mm where mm.meeting_key = s.meeting_key and mm.name = a->>'name')
       ) then
      v_affected := v_affected + 1;
      v_removed := v_removed || jsonb_build_array(person);
    end if;
  end loop;

  if v_affected > 5 then
    v_blocked := coalesce(v_blocked, 'more than 5 people would be removed in one run (' || v_affected || ')');
  end if;

  -- Restores: archived rows whose person is no longer disabled.
  select coalesce(jsonb_agg(distinct x.email), '[]'::jsonb) into v_restored
  from l10.woven_hub_removals x
  where x.restored_at is null and (x.user_id is null or not (x.user_id = any(v_disabled_users)));

  if p_dry_run or v_blocked is not null then
    v_result := jsonb_build_object('dry_run', true, 'blocked', v_blocked, 'would_remove', v_removed,
                                   'would_restore', v_restored, 'plan', plan);
    insert into l10.woven_removal_runs (dry_run, result) values (true, v_result);
    return v_result;
  end if;

  perform pg_advisory_xact_lock(hashtext('l10.apply_woven_disabled_removals'));

  -- Remove
  for person in select * from jsonb_array_elements(v_removed) loop
    v_uid := (person->>'user_id')::uuid;

    for rec in
      select mm.meeting_key, mm.name from l10.meeting_members mm
      join app.profiles p on p.user_id = v_uid
      where lower(btrim(mm.name)) = lower(btrim(p.display_name))
         or exists (select 1 from app.person_names pn where pn.user_id = v_uid and pn.name_key = lower(btrim(mm.name)))
    loop
      insert into l10.woven_hub_removals (user_id, email, display_name, kind, meeting_key, name, reason, source)
      values (v_uid, person->>'email', person->>'hub_name', 'seat', rec.meeting_key, rec.name, 'Disabled by Woven sync', person->>'sources');
      delete from l10.meeting_members where meeting_key = rec.meeting_key and name = rec.name;
      if not exists (select 1 from l10.attendee_removals ar where ar.meeting_key = rec.meeting_key and ar.name = rec.name) then
        insert into l10.attendee_removals (meeting_key, name, removed_by) values (rec.meeting_key, rec.name, null);
        insert into l10.woven_hub_removals (user_id, email, display_name, kind, meeting_key, name, reason, source)
        values (v_uid, person->>'email', person->>'hub_name', 'attendee_removal', rec.meeting_key, rec.name, 'Disabled by Woven sync', person->>'sources');
      end if;
    end loop;

    -- Attendee entries in the saved meeting document for meetings where the person is not on the member list.
    for rec in
      select distinct s.meeting_key, a->>'name' as name from l10.meeting_state s
      cross join lateral jsonb_array_elements(case when jsonb_typeof(s.data->'attendees') = 'array' then s.data->'attendees' else '[]'::jsonb end) a
      join app.profiles p on p.user_id = v_uid
      where (lower(btrim(a->>'name')) = lower(btrim(p.display_name))
             or exists (select 1 from app.person_names pn where pn.user_id = v_uid and pn.name_key = lower(btrim(a->>'name'))))
        and not exists (select 1 from l10.meeting_members mm where mm.meeting_key = s.meeting_key and mm.name = a->>'name')
        and not exists (select 1 from l10.attendee_removals ar where ar.meeting_key = s.meeting_key and ar.name = a->>'name')
    loop
      insert into l10.attendee_removals (meeting_key, name, removed_by) values (rec.meeting_key, rec.name, null);
      insert into l10.woven_hub_removals (user_id, email, display_name, kind, meeting_key, name, reason, source)
      values (v_uid, person->>'email', person->>'hub_name', 'attendee_removal', rec.meeting_key, rec.name, 'Disabled by Woven sync', person->>'sources');
    end loop;

    for rec in select * from app.user_roles r where r.user_id = v_uid loop
      insert into l10.woven_hub_removals (user_id, email, display_name, kind, role, payload, reason, source)
      values (v_uid, person->>'email', person->>'hub_name', 'role', rec.role,
              jsonb_build_object('granted_at', rec.granted_at, 'granted_by', rec.granted_by, 'expires_at', rec.expires_at, 'note', rec.note),
              'Disabled by Woven sync', person->>'sources');
      delete from app.user_roles where user_id = v_uid and role = rec.role;
    end loop;
  end loop;

  -- Restore people who are enabled again.
  for rec in
    select * from l10.woven_hub_removals x
    where x.restored_at is null and (x.user_id is null or not (x.user_id = any(v_disabled_users)))
    order by case x.kind when 'seat' then 1 when 'role' then 2 else 3 end
  loop
    if rec.kind = 'seat' then
      insert into l10.meeting_members (meeting_key, name) values (rec.meeting_key, rec.name) on conflict do nothing;
    elsif rec.kind = 'role' then
      insert into app.user_roles (user_id, role, granted_at, granted_by, expires_at, note)
      values (rec.user_id, rec.role, coalesce((rec.payload->>'granted_at')::timestamptz, now()), (rec.payload->>'granted_by')::uuid,
              (rec.payload->>'expires_at')::timestamptz, rec.payload->>'note')
      on conflict (user_id, role) do nothing;
    elsif rec.kind = 'attendee_removal' then
      delete from l10.attendee_removals where meeting_key = rec.meeting_key and name = rec.name;
    end if;
    update l10.woven_hub_removals set restored_at = now() where id = rec.id;
  end loop;

  v_result := jsonb_build_object('dry_run', false, 'blocked', null, 'removed', v_removed, 'restored', v_restored);
  insert into l10.woven_removal_runs (dry_run, result) values (false, v_result);
  return v_result;
end;
$$;

-- Called by the refresher (company brain sync) with the current account list of one source app.
create or replace function public.hub_woven_status_receive(p_source text, p_rows jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if p_source not in ('ask_sunny','ask_bubbles') then
    return jsonb_build_object('ok', false, 'error', 'unknown source');
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) < 5 then
    return jsonb_build_object('ok', false, 'error', 'account list missing or too short; snapshot left unchanged');
  end if;
  delete from l10.woven_account_status where source = p_source;
  insert into l10.woven_account_status (source, email, display_name, app_status, woven_linked, woven_status)
  select p_source, lower(btrim(r->>'email')), r->>'display_name', r->>'status',
         coalesce((r->>'woven_linked')::boolean, false), r->>'woven_status'
  from jsonb_array_elements(p_rows) r
  where coalesce(btrim(r->>'email'), '') <> ''
  on conflict (source, email) do update set display_name = excluded.display_name, app_status = excluded.app_status,
    woven_linked = excluded.woven_linked, woven_status = excluded.woven_status, refreshed_at = now();
  get diagnostics n = row_count;
  insert into l10.woven_status_refresh (source, refreshed_at, row_count) values (p_source, now(), n)
  on conflict (source) do update set refreshed_at = now(), row_count = n;
  return jsonb_build_object('ok', true, 'source', p_source, 'rows', n, 'result', l10.apply_woven_disabled_removals(false));
end;
$$;

create or replace function public.hub_woven_removal_preview()
returns jsonb language sql stable security definer set search_path = '' as $$
  select l10.woven_removal_plan()
$$;

revoke all on function l10.woven_users_for_email(text), l10.woven_removal_plan(), l10.apply_woven_disabled_removals(boolean) from public, anon, authenticated;
revoke all on function public.hub_woven_status_receive(text, jsonb), public.hub_woven_removal_preview() from public, anon, authenticated;
grant execute on function public.hub_woven_status_receive(text, jsonb), public.hub_woven_removal_preview() to service_role;
