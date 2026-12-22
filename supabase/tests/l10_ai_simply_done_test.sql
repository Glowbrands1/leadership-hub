-- AI Simply Done (20270110120000). SYNTHETIC accounts only. Every check raises on failure.
\set ON_ERROR_STOP on
\o /dev/null

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000f1', 'ai-listed@example.test', now()),
  ('00000000-0000-0000-0000-0000000000f2', 'ai-other@example.test', now()),
  ('00000000-0000-0000-0000-0000000000f3', 'ai-admin@example.test', now());
insert into app.person_names (user_id, name) values ('00000000-0000-0000-0000-0000000000f1', 'Madeline Patterson');
insert into app.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000f2', 'meeting_maintenance'),
  ('00000000-0000-0000-0000-0000000000f3', 'hub_admin');

do $$
declare r text := l10.role_for('ai-simply-done');
begin
  if not exists (select 1 from app.roles where role = r) then raise exception 'the role % does not exist', r; end if;
  if not app.has_role_for('00000000-0000-0000-0000-0000000000f1', r) then raise exception 'an attendee cannot open it'; end if;
  if app.has_role_for('00000000-0000-0000-0000-0000000000f2', r) then raise exception 'a non-attendee opens it'; end if;
  if not app.has_role_for('00000000-0000-0000-0000-0000000000f3', r) then raise exception 'an admin cannot open it'; end if;
  if not (l10.reference_hidden('ai-simply-done') and l10.reference_hidden('crunch')) or l10.reference_hidden('maintenance') then raise exception 'reference views'; end if;
  if exists (select 1 from l10.partner_meetings where meeting_key = 'ai-simply-done')
     or exists (select 1 from l10.partner_calendar_meetings where meeting_key = 'ai-simply-done') then raise exception 'on an Ask app'; end if;
  if (select count(*) from l10.meetings where key = 'ai-simply-done' and name = 'AI Simply Done' and schedule_weekday is null) <> 1 then raise exception 'the meeting'; end if;
  if (select string_agg(name, ',' order by name) from l10.meeting_members where meeting_key = 'ai-simply-done')
     is distinct from 'Curt Bowen,Madeline Patterson,Marissa Lempka' then raise exception 'attendees'; end if;
end $$;

-- An attendee opens it before anything has been saved, and saves its first page.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000f1","role":"authenticated"}', false);
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f1', false);
set role authenticated;
do $$
begin
  if not exists (select 1 from public.l10_my_meetings() m where m.key = 'ai-simply-done') then raise exception 'not listed as open'; end if;
  perform public.l10_load_meeting('ai-simply-done');
  perform public.l10_save_meeting('ai-simply-done', 0, '{"issues":[{"id":"i1","title":"First"}]}'::jsonb);
end $$;
reset role;
\o
select 'l10 ai simply done tests passed';
