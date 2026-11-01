-- DRAFT, not applied to any project. What the app calls for notifications (public.* wrappers; the app and
-- l10 schemas are not exposed). SECURITY DEFINER with an empty search_path; each function acts only for
-- auth.uid() and repeats the table policy: a note is visible only while the person still holds the meeting's
-- role. Read notes are kept 90 days.

create function public.notifications_list(p_limit integer default 50, p_unread_only boolean default false)
returns table (id uuid, kind text, meeting_key text, meeting_name text, item_id text, excerpt text,
               actor_id uuid, actor_name text, count integer, created_at timestamptz, updated_at timestamptz,
               read_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select n.id, n.kind, n.meeting_key, m.name, n.item_id, n.excerpt, n.actor_id, n.actor_name, n.count,
         n.created_at, n.updated_at, n.read_at
  from app.notifications n
  join l10.meetings m on m.key = n.meeting_key
  where n.recipient = (select auth.uid())
    and app.has_role(l10.role_for(n.meeting_key))
    and (n.read_at is null or n.read_at > now() - interval '90 days')
    and (not coalesce(p_unread_only, false) or n.read_at is null)
  order by n.updated_at desc
  limit least(greatest(coalesce(p_limit, 50), 1), 200)
$$;

create function public.notifications_unread_count()
returns integer
language sql stable security definer set search_path = ''
as $$
  select count(*)::integer from app.notifications n
  where n.recipient = (select auth.uid()) and n.read_at is null
    and app.has_role(l10.role_for(n.meeting_key))
$$;

-- Marks the given notes (yours only) read; returns how many changed.
create function public.notifications_mark_read(p_ids uuid[])
returns integer
language plpgsql security definer set search_path = ''
as $$
declare c integer;
begin
  update app.notifications n set read_at = now()
   where n.recipient = (select auth.uid()) and n.read_at is null and n.id = any(coalesce(p_ids, '{}'::uuid[]));
  get diagnostics c = row_count;
  return c;
end;
$$;

create function public.notifications_mark_all_read()
returns integer
language plpgsql security definer set search_path = ''
as $$
declare c integer;
begin
  update app.notifications n set read_at = now()
   where n.recipient = (select auth.uid()) and n.read_at is null;
  get diagnostics c = row_count;
  return c;
end;
$$;

-- { kind: boolean } for every kind a person can switch, defaults filled in.
create function public.notification_prefs_get()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_object_agg(k.kind, coalesce(p.enabled, app.notification_default(k.kind)))
  from (values ('mention'), ('todo_assigned'), ('rock_added'), ('rock_changed'), ('issue_added'),
               ('issue_solved'), ('recap_saved'), ('ai_suggestion'), ('edited')) as k (kind)
  left join app.notification_prefs p on p.user_id = (select auth.uid()) and p.kind = k.kind
  where (select auth.uid()) is not null
$$;

create function public.notification_prefs_set(p_kind text, p_enabled boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  if p_kind is null or p_enabled is null
     or p_kind not in ('mention','todo_assigned','rock_added','rock_changed','issue_added','issue_solved',
                       'recap_saved','ai_suggestion','edited') then
    raise exception 'unknown notification kind' using errcode = '22023';
  end if;
  insert into app.notification_prefs (user_id, kind, enabled) values ((select auth.uid()), p_kind, p_enabled)
  on conflict (user_id, kind) do update set enabled = excluded.enabled;
end;
$$;

-- Housekeeping for an administrator or a scheduled job (not callable through the API).
create function app.purge_old_notifications()
returns integer
language plpgsql security definer set search_path = ''
as $$
declare c integer;
begin
  delete from app.notifications where read_at < now() - interval '90 days';
  get diagnostics c = row_count;
  return c;
end;
$$;
revoke all on function app.purge_old_notifications() from public, anon, authenticated;
grant execute on function app.purge_old_notifications() to service_role;

revoke all on function public.notifications_list(integer, boolean), public.notifications_unread_count(),
  public.notifications_mark_read(uuid[]), public.notifications_mark_all_read(),
  public.notification_prefs_get(), public.notification_prefs_set(text, boolean) from public, anon;
grant execute on function public.notifications_list(integer, boolean), public.notifications_unread_count(),
  public.notifications_mark_read(uuid[]), public.notifications_mark_all_read(),
  public.notification_prefs_get(), public.notification_prefs_set(text, boolean) to authenticated;
