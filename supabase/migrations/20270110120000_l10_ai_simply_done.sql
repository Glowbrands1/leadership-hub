-- AI Simply Done, a new L10 in the Hub (Marissa, 22 Dec 2026: "create an L10 meeting in the leadership hub titled AI Simply
-- Done ... just need to have the business best and IDS sections, we do not need scorecards or rocks").
--
-- 1. One new meeting with its own record, history, recaps and role (meeting_ai_simply_done). No role is granted and no day
--    is set, so it is on no calendar until someone who can open it sets one. Its sections are in config.ts.
-- 2. Attendees (Pau, 22 Dec 2026): only Marissa Lempka, Curt Bowen, Madeline Patterson. Being listed opens the meeting (app.has_role_for).
-- 3. No Reference views (config.ts NO_REFERENCE). Hub only: not on the Ask Sunny or Ask Bubbles lists.
--
-- Rollback (only while nothing has been saved in it): delete the key from l10.meeting_members, l10.meeting_state,
-- l10.meeting_state_history and l10.meetings, and the role from app.roles.

insert into l10.meetings (key, name, team, cadence, description) values
  ('ai-simply-done', 'AI Simply Done', 'AI Simply Done', 'Weekly · 60 min', 'Business bests and issues for AI Simply Done.')
on conflict (key) do nothing;

insert into app.roles (role, description) values
  ('meeting_ai_simply_done', 'Attends and edits the AI Simply Done L10.')
on conflict (role) do nothing;

create or replace function l10.reference_hidden(p_meeting_key text)
returns boolean language sql immutable set search_path = ''
as $$ select p_meeting_key in ('stc-dm', 'bcs-dm', 'bcs-gm', 'stc-sd-one', 'stc-sd-two', 'stc-sd-three', 'hr', 'crunch', 'ai-simply-done') $$;
revoke all on function l10.reference_hidden(text) from public, anon, authenticated, service_role;

-- l10.meeting_members is MEMBERS (meeting-members-sql.test.ts reads this list). Only ai-simply-done is new; the rest are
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
  ('maintenance', 'Jon Baumgartner'),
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
  ('crunch', 'Paulyne Camacho'),
  ('ai-simply-done', 'Marissa Lempka'),
  ('ai-simply-done', 'Curt Bowen'),
  ('ai-simply-done', 'Madeline Patterson')
) as v(k, n)
where exists (select 1 from l10.meetings m where m.key = v.k)
on conflict (meeting_key, name) do nothing;
