-- The JBA HR L10 and the Crunch L10 in the Hub (Pau, 16 Dec 2026: "yes build the HR and crunch meetings in a separate PR").
--
-- 1. Two new meetings, each its own record, history, recaps and role (meeting_hr, meeting_crunch). No role is granted.
--    Neither has a day set (they last met on 7 Apr and 14 Feb 2026), so neither shows on a calendar until someone who
--    can open it sets one. From then on the calendar shows its name and time, as for every meeting.
-- 2. Attendees, as in each Bloom Growth meeting: HR = Marissa Lempka, Colene Schildt, Paulyne Camacho; Crunch = Marissa
--    Lempka, Paulyne Camacho, plus DJ Wade (Pau, 17 Dec 2026: "yes give DJ access"). Being listed opens the meeting (app.has_role_for). Hub admins open every meeting, HR too.
-- 3. Neither has the Reference views: Bloom Growth holds no business plan for them (config.ts NO_REFERENCE).
-- 4. Hub only: not on the Ask Sunny or Ask Bubbles lists (l10.partner_meetings, l10.partner_calendar_meetings).
-- Their Bloom Growth content is not here, because this repository is public: it is loaded separately, after this runs.
--
-- Rollback (only while nothing has been saved in them): delete the two keys from l10.meeting_members, l10.meeting_state,
-- l10.meeting_state_history and l10.meetings, and the two roles from app.roles.

insert into l10.meetings (key, name, team, cadence, description) values
  ('hr',     'JBA HR L10', 'Human Resources',    'Weekly · 32 min', 'HR goals, to-dos and issues across the brands.'),
  ('crunch', 'Crunch L10', 'Crunch · Deerfield', 'Weekly · 55 min', 'Crunch Deerfield scorecard, headlines, to-dos and issues.')
on conflict (key) do nothing;

insert into app.roles (role, description) values
  ('meeting_hr',     'Attends and edits the JBA HR L10.'),
  ('meeting_crunch', 'Attends and edits the Crunch L10.')
on conflict (role) do nothing;

create or replace function l10.reference_hidden(p_meeting_key text)
returns boolean language sql immutable set search_path = ''
as $$ select p_meeting_key in ('stc-dm', 'bcs-dm', 'bcs-gm', 'stc-sd-one', 'stc-sd-two', 'stc-sd-three', 'hr', 'crunch') $$;
revoke all on function l10.reference_hidden(text) from public, anon, authenticated, service_role;

-- l10.meeting_members is MEMBERS (meeting-members-sql.test.ts reads this list). Only hr and crunch are new; the rest are
-- listed again so the test can read the whole list, and "on conflict do nothing" leaves them as they are.
insert into l10.meeting_members (meeting_key, name)
select v.k, v.n from (values
  ('leadership', 'Curt Bowen'),
  ('leadership', 'Marissa Lempka'),
  ('leadership', 'Madeline Patterson'),
  ('stc-dm', 'Sarah Cotton'),
  ('stc-dm', 'Shelley Harrison'),
  ('bcs-dm', 'Curt Bowen'),
  ('bcs-dm', 'Marissa Lempka'),
  ('bcs-dm', 'Madeline Patterson'),
  ('bcs-dm', 'Colene Schildt'),
  ('bcs-dm', 'DJ Wade'),
  ('bcs-dm', 'Amber Krueger'),
  ('bcs-dm', 'Crystal Robinson'),
  ('bcs-gm', 'Curt Bowen'),
  ('bcs-gm', 'Marissa Lempka'),
  ('bcs-gm', 'Madeline Patterson'),
  ('bcs-gm', 'Colene Schildt'),
  ('bcs-gm', 'DJ Wade'),
  ('bcs-gm', 'Amber Krueger'),
  ('bcs-gm', 'Crystal Robinson'),
  ('bcs-gm', 'Andrea Roe'),
  ('bcs-gm', 'Isabelle Nelson'),
  ('bcs-gm', 'Erika Smith'),
  ('bcs-gm', 'Jordan Bolte'),
  ('bcs-gm', 'Aliza Bourne'),
  ('bcs-gm', 'Ella Johnson'),
  ('bcs-gm', 'Jessa McTighe'),
  ('maintenance', 'Cory Frasier'),
  ('maintenance', 'Jon Baumgarner'),
  ('maintenance', 'Caden Bowen'),
  ('maintenance', 'Curt Bowen'),
  ('maintenance', 'Marissa Lempka'),
  ('maintenance', 'Matt Skaggs'),
  ('stc-sd-one', 'Kivryn Belville'),
  ('stc-sd-one', 'Brandi Algya'),
  ('stc-sd-one', 'Kateryna Wiggam'),
  ('stc-sd-one', 'Taylor Garcia'),
  ('stc-sd-one', 'Machelle Jewett'),
  ('stc-sd-one', 'Kammala Ruckle'),
  ('stc-sd-one', 'Allison Brandt'),
  ('stc-sd-two', 'Sarah Cotton'),
  ('stc-sd-two', 'Savana Sonier'),
  ('stc-sd-two', 'Courtnee Bond'),
  ('stc-sd-two', 'Erin Nelson'),
  ('stc-sd-two', 'Kristin Foltz'),
  ('stc-sd-two', 'Kailey Sejkora'),
  ('stc-sd-two', 'Kylie Burt'),
  ('stc-sd-two', 'Aundasey Wilson'),
  ('stc-sd-two', 'Carly Dolt'),
  ('stc-sd-two', 'Grace Heusinkvelt'),
  ('stc-sd-three', 'Shelley Harrison'),
  ('stc-sd-three', 'Veronica Farris'),
  ('stc-sd-three', 'Kaitlyn Mazzei'),
  ('hr', 'Marissa Lempka'),
  ('hr', 'Colene Schildt'),
  ('hr', 'Paulyne Camacho'),
  ('crunch', 'Marissa Lempka'),
  ('crunch', 'DJ Wade'),
  ('crunch', 'Paulyne Camacho')
) as v(k, n)
where exists (select 1 from l10.meetings m where m.key = v.k)
on conflict (meeting_key, name) do nothing;
