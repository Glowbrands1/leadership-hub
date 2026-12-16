-- The JBA HR L10 and the Crunch L10 (20270107120000). SYNTHETIC accounts only. Every check raises on failure.
\set ON_ERROR_STOP on
\o /dev/null

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000e1', 'hc-listed@example.test', now()),
  ('00000000-0000-0000-0000-0000000000e2', 'hc-other@example.test', now()),
  ('00000000-0000-0000-0000-0000000000e3', 'hc-admin@example.test', now());
insert into app.person_names (user_id, name) values ('00000000-0000-0000-0000-0000000000e1', 'Colene Schildt');
insert into app.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000e2', 'meeting_maintenance'),
  ('00000000-0000-0000-0000-0000000000e3', 'hub_admin');

do $$
declare
  listed uuid := '00000000-0000-0000-0000-0000000000e1';
  other  uuid := '00000000-0000-0000-0000-0000000000e2';
  adm    uuid := '00000000-0000-0000-0000-0000000000e3';
begin
  -- HR's list opens HR, and only HR; another meeting's role opens neither; an admin opens both.
  if not app.has_role_for(listed, 'meeting_hr') then raise exception 'an HR attendee cannot open HR'; end if;
  if app.has_role_for(listed, 'meeting_crunch') then raise exception 'an HR attendee opens Crunch'; end if;
  if app.has_role_for(other, 'meeting_hr') or app.has_role_for(other, 'meeting_crunch') then raise exception 'a non-attendee opens HR or Crunch'; end if;
  if not (app.has_role_for(adm, 'meeting_hr') and app.has_role_for(adm, 'meeting_crunch')) then raise exception 'an admin cannot open them'; end if;
  if not (l10.reference_hidden('hr') and l10.reference_hidden('crunch')) or l10.reference_hidden('maintenance') then raise exception 'reference views'; end if;
  -- Hub only, and on no calendar until a day is set.
  if exists (select 1 from l10.partner_meetings where meeting_key in ('hr', 'crunch'))
     or exists (select 1 from l10.partner_calendar_meetings where meeting_key in ('hr', 'crunch')) then raise exception 'on an Ask app'; end if;
  if exists (select 1 from l10.meetings where key in ('hr', 'crunch') and schedule_weekday is not null) then raise exception 'a day is set'; end if;
  if (select string_agg(meeting_key || ':' || name, ',' order by meeting_key, name) from l10.meeting_members where meeting_key in ('hr', 'crunch'))
     is distinct from 'crunch:DJ Wade,crunch:Marissa Lempka,crunch:Paulyne Camacho,hr:Colene Schildt,hr:Marissa Lempka,hr:Paulyne Camacho' then raise exception 'attendees'; end if;
end $$;
\o
select 'l10 hr / crunch meetings tests passed';
