-- The BCS GM L10 in Ask Bubbles and the three STC SD L10s in Ask Sunny (the owner, 17 Nov 2026: "Let's also proceed
-- with building out GM L10 in Bubbles and SD L10 in Ask Sunny ... Ask Sunny will need three separate district meeting
-- spaces ... Each district needs its own attendees, scorecard, to-dos, IDS list, and meeting history").
--
-- 1. Three new meetings, each its own record, history, recaps and role (meeting_stc_sd_one, _two, _three). Who holds
--    each role is granted with SQL by an admin, as for every meeting (no people in this migration).
-- 2. None of the four has the Reference views (they run Segue, Scorecard, To-dos, IDS, Conclude; config.ts
--    NO_REFERENCE): l10.reference_hidden gains them, so every read leaves a stored Business Plan and seats out and every
--    save keeps them (20261203120000; nothing deleted).
-- 3. The partner allowlist: ask-bubbles may open bcs-gm, ask-sunny the three SD L10s. Each person still needs the
--    meeting's role (or hub_admin), exactly as for the DM L10s.

insert into l10.meetings (key, name, team, cadence, description) values
  ('stc-sd-one',   'Rachael''s SD L10', 'STC Salon Directors · Rachael''s district', 'Weekly · 60 min', 'Manhattan, Lincoln O Street, Lincoln 27th, Lincoln Pine Lake, Grand Island and Kearney.'),
  ('stc-sd-two',   'Sarah''s SD L10',   'STC Salon Directors · Sarah''s district',   'Weekly · 60 min', 'Omaha Maple, Omaha Center, Omaha Pacific, St. Joseph, Liberty and Wornall.'),
  ('stc-sd-three', 'Shelley''s SD L10', 'STC Salon Directors · Shelley''s district', 'Weekly · 60 min', 'Lawrence, Overland Park and Shawnee.')
on conflict (key) do nothing;

insert into app.roles (role, description) values
  ('meeting_stc_sd_one',   'Attends and edits Rachael''s STC SD L10.'),
  ('meeting_stc_sd_two',   'Attends and edits Sarah''s STC SD L10.'),
  ('meeting_stc_sd_three', 'Attends and edits Shelley''s STC SD L10.')
on conflict (role) do nothing;

create or replace function l10.reference_hidden(p_meeting_key text)
returns boolean language sql immutable set search_path = ''
as $$ select p_meeting_key in ('stc-dm', 'bcs-dm', 'bcs-gm', 'stc-sd-one', 'stc-sd-two', 'stc-sd-three') $$;
revoke all on function l10.reference_hidden(text) from public, anon, authenticated, service_role;

insert into l10.partner_meetings (partner_id, meeting_key, note) values
  ('ask-bubbles', 'bcs-gm',       'Ask Bubbles: BCS GM L10'),
  ('ask-sunny',   'stc-sd-one',   'Ask Sunny: STC SD L10 (Rachael''s district)'),
  ('ask-sunny',   'stc-sd-two',   'Ask Sunny: STC SD L10 (Sarah''s district)'),
  ('ask-sunny',   'stc-sd-three', 'Ask Sunny: STC SD L10 (Shelley''s district)')
on conflict do nothing;
