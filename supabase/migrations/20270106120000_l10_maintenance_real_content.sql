-- The Maintenance L10 shows its own meeting (Pau, 16 Dec 2026). Changes the Maintenance L10 only.
--
-- Why: the Maintenance L10's page was the previous app's (Lovable) sample meeting. Lovable filled every new meeting with
-- demo content (docs/reference/lovable/hooks/use-l10-meeting.ts: seedScorecard, seedRocks, seedHeadlines, seedTodos,
-- seedIssues, seedAttendees); someone opened Maintenance there once (24 Aug 2026), which saved that sample as its data,
-- and the Lovable import copied it here (_source.from = 'lovable'). Nobody has saved it in the Hub since, so it still
-- showed the STC/BCS sales scorecard, Marissa's and Madeline's rocks, two sample headlines, two sample to-dos and five
-- sample issues.
--
-- 1. l10.meeting_state, maintenance only: the version shown now is kept in l10.meeting_state_history (as every save
--    does), then the page is replaced with its last real meeting (Bloom Growth, 12/02/2026):
--      scorecard                      its six Bloom Growth measurables with every weekly value from the export
--                                     (Maintenance_Meeting_L10_Metrics_Weekly_2025-10-01_to_2026-12-27): weeks ending
--                                     01/11/2026 (the first with a value) to 12/13/2026, oldest first, as weekEndings;
--                                     a week without a value is null. All goals are "at most". Owners as in Bloom, but
--                                     Jon written as on this page ("Jon Baumgarner"; Bloom has "Jon Baumgartner").
--      rocks, headlines               empty (the meeting has none; nothing is invented)
--      todos                          its four open to-dos, owned by Cory Frasier, with the due dates Bloom Growth shows
--                                     now (the cameras 12/31/2026; the 12/02 summary email had 12/30)
--      issues                         open (Short term), as Bloom Growth lists them now, oldest first: Bed Move/Equipment
--                                     Install Progress and KC PMs (Marissa Lempka); Privacy Screen cleaning process (Madeline
--                                     Patterson, Bloom's "MP"); Wornall Middle Thermostat, Ryco Tan Supply - St. Louis and
--                                     Yellow Frog → St. Joseph Wall Patch Update?? (Cory Frasier); Hydros overheating and
--                                     poly arms/cords (Madeline Patterson).
--                                     "Recently solved": its five issues solved 12/02/2026 (Cory Frasier), and the two
--                                     solved 11/18/2026 (Lockout/Tagout Supplies, Cory Frasier; Maintenance Hiring,
--                                     Marissa Lempka). Bloom's reminder-email "overdue to-dos" were its own samples: not added.
--      attendees                      cleared (the page lists the meeting's members; Lovable's three sample rows go)
--    Everything else in the document (cascade, vto, seats) is kept as it is.
--    It refuses, changing nothing, unless the page is still the untouched Lovable import (version 2, never saved by
--    a person), so a meeting someone has run since is never overwritten.
-- 2. l10.meeting_members, maintenance only: Cory Frasier, Jon Baumgarner, Caden Bowen, Curt Bowen, Marissa Lempka and
--    Matt Skaggs (MEMBERS in src/lib/meetings/config.ts); Madeline Patterson and the first-name rows "Jon" and "Caden"
--    are off it. The other meetings' rows are listed again only so meeting-members-sql.test.ts can read the whole list;
--    "on conflict do nothing" leaves them exactly as they are (they already match).
--    Access does not change: Cory, Jon, Caden and Matt hold meeting_maintenance; Curt, Marissa and Madeline are hub admins.
--
-- Rollback: restore the kept version from the meeting's History page (or copy it back from l10.meeting_state_history),
-- and re-run the l10.meeting_members block of 20261230120000_l10_sd_access_dec7.sql for maintenance.

do $$
declare
  cur l10.meeting_state%rowtype;
  solved_at constant text := '2026-12-02T20:00:00.000Z';
  solved_nov18 constant text := '2026-11-18T20:00:00.000Z';
  owner constant text := 'Cory Frasier';
begin
  select * into cur from l10.meeting_state where meeting_key = 'maintenance' for update;
  if not found then
    raise exception 'maintenance: no saved page to replace';
  end if;
  if cur.version <> 2 or cur.updated_by is not null or coalesce(cur.data -> '_source' ->> 'from', '') <> 'lovable' then
    raise exception 'maintenance: the page has been saved since the Lovable import (version %), so it is left as it is', cur.version;
  end if;

  insert into l10.meeting_state_history (meeting_key, version, data, saved_at, saved_by)
  values (cur.meeting_key, cur.version, cur.data, cur.updated_at, cur.updated_by);

  update l10.meeting_state
     set data = (cur.data - 'attendees')
                || jsonb_build_object(
                     '_source', jsonb_build_object('from', 'bloom-growth', 'meeting_key', 'maintenance', 'meeting_date', '2026-12-02'),
                     'attendees', '[]'::jsonb,
                     'weekEndings', '["01/11/2026", "01/18/2026", "01/25/2026", "02/01/2026", "02/08/2026", "02/15/2026", "02/22/2026", "03/01/2026", "03/08/2026", "03/15/2026", "03/22/2026", "03/29/2026", "04/05/2026", "04/12/2026", "04/19/2026", "04/26/2026", "05/03/2026", "05/10/2026", "05/17/2026", "05/24/2026", "05/31/2026", "06/07/2026", "06/14/2026", "06/21/2026", "06/28/2026", "07/05/2026", "07/12/2026", "07/19/2026", "07/26/2026", "08/02/2026", "08/09/2026", "08/16/2026", "08/23/2026", "08/30/2026", "09/06/2026", "09/13/2026", "09/20/2026", "09/27/2026", "10/04/2026", "10/11/2026", "10/18/2026", "10/25/2026", "11/01/2026", "11/08/2026", "11/15/2026", "11/22/2026", "11/29/2026", "12/06/2026", "12/13/2026"]'::jsonb,
                     'weekCount', 49,
                     'scorecard', jsonb_build_array(
                       '{"id": "mnt-stc-woven-tickets", "metric": "STC Woven Tickets (Days Open)", "owner": "Cory Frasier", "goal": "≤ 14", "goalValue": 14.0, "higherIsBetter": false, "format": "number", "weeks": [null, null, null, null, null, 6.28, null, 7.97, null, 5.43, null, 7.47, null, 3.09, null, 8.79, null, null, null, 13.61, null, null, null, null, null, 10.53, null, 13.26, 13.8, null, 10.08, null, null, null, 12.64, null, null, null, 14.65, null, null, null, 15.14, null, 11.88, null, 16.47, null, null]}'::jsonb,
                       '{"id": "mnt-bcs-woven-tickets", "metric": "BCS Tickets - Woven", "owner": "Cory Frasier", "goal": "≤ 14", "goalValue": 14.0, "higherIsBetter": false, "format": "number", "weeks": [null, null, null, null, null, 18.37, null, 31.23, null, 11.69, null, 10.15, null, 5.14, null, 4.47, null, null, null, 9.77, null, null, null, null, null, 9.76, null, 9.33, 6.32, null, 11.3, null, null, null, 7.21, null, null, null, 13.84, null, null, null, 5.08, null, 6.0, null, 11.6, null, null]}'::jsonb,
                       '{"id": "mnt-stc-maint-exp", "metric": "STC Maint. Exp (invoices MTD)", "owner": "Cory Frasier", "goal": "≤ $10,000", "goalValue": 10000.0, "higherIsBetter": false, "format": "currency", "weeks": [2899.29, 6816.23, 7691.15, 9042.26, 11830.0, 5122.35, 6224.51, 9522.35, 2737.24, 6010.8, 8100.71, 8412.57, 1239.06, 2437.12, 7135.3, 8333.04, 11267.94, 1977.71, 3068.02, 6252.18, 7446.21, 521.7, 3805.75, 6792.07, 8751.38, 1484.19, 5190.77, 8042.74, 11629.02, 1577.38, 3394.0, 6518.86, 8393.36, 11933.8, 2843.1, 5741.56, 9128.84, 11659.18, 1667.0, 5025.35, 9282.29, 13084.45, 14304.79, 1365.31, 6834.29, 14433.56, 16913.13, null, null]}'::jsonb,
                       '{"id": "mnt-cory-vehicle-inv", "metric": "Cory''s Vehicle Inventory", "owner": "Cory Frasier", "goal": "≤ $1,500", "goalValue": 1500.0, "higherIsBetter": false, "format": "currency", "weeks": [null, null, null, null, null, 1398.83, null, 1321.43, null, 1351.98, null, 1351.98, null, 1294.38, null, 746.81, null, null, null, 1273.68, null, null, null, null, null, 1389.48, null, 1460.68, 1203.97, null, 1165.42, null, null, null, 1132.82, null, null, null, 1271.34, null, null, null, 1357.74, null, 1646.84, null, 1452.83, null, null]}'::jsonb,
                       '{"id": "mnt-jon-vehicle-inv", "metric": "Jon''s Vehicle Inventory", "owner": "Jon Baumgarner", "goal": "≤ $5,500", "goalValue": 5500.0, "higherIsBetter": false, "format": "currency", "weeks": [null, null, null, null, null, 4055.0, null, null, null, 4794.78, null, 4775.48, null, 4862.28, null, 4974.73, null, null, null, 4055.0, null, null, null, null, null, 4791.79, null, null, 4768.49, null, 4903.71, null, null, null, 5155.41, null, null, null, 5155.41, null, null, null, 5021.43, null, 5155.41, null, 5066.11, null, null]}'::jsonb,
                       '{"id": "mnt-matt-vehicle-inv", "metric": "Matt''s Vehicle Inventory", "owner": "Cory Frasier", "goal": "≤ $1,500", "goalValue": 1500.0, "higherIsBetter": false, "format": "currency", "weeks": [null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, 631.29, null, null]}'::jsonb),
                     'rocks', '[]'::jsonb,
                     'headlines', '[]'::jsonb,
                     'todos', jsonb_build_array(
                       jsonb_build_object('id', 'mnt-todo-1', 'text', 'Replace Camera @ 27th Street (S. Hallway looking west)', 'owner', owner, 'due', '12/31/2026', 'dueDate', '2026-12-31', 'done', false),
                       jsonb_build_object('id', 'mnt-todo-2', 'text', 'Replace Lobby Camera at STC-Kearney (Older Camera-Interference)', 'owner', owner, 'due', '12/31/2026', 'dueDate', '2026-12-31', 'done', false),
                       jsonb_build_object('id', 'mnt-todo-3', 'text', 'Remove Corner Seats & Repair/Paint Walls in Rooms 18-20 @ Omaha-Center', 'owner', owner, 'due', '01/31/2027', 'dueDate', '2027-01-31', 'done', false),
                       jsonb_build_object('id', 'mnt-todo-4', 'text', 'Washer Dryer Combo @ Overland Park', 'owner', owner, 'due', '12/09/2026', 'dueDate', '2026-12-09', 'done', false)),
                     'issues', jsonb_build_array(
                       jsonb_build_object('id', 'mnt-open-1', 'title', 'Bed Move/Equipment Install Progress', 'notes', '', 'owner', 'Marissa Lempka', 'resolved', false),
                       jsonb_build_object('id', 'mnt-open-2', 'title', 'KC PMs', 'notes', '', 'owner', 'Marissa Lempka', 'resolved', false),
                       jsonb_build_object('id', 'mnt-open-3', 'title', 'Privacy Screen cleaning process', 'notes', '', 'owner', 'Madeline Patterson', 'resolved', false),
                       jsonb_build_object('id', 'mnt-open-4', 'title', 'Wornall Middle Thermostat', 'notes', '', 'owner', owner, 'resolved', false),
                       jsonb_build_object('id', 'mnt-open-5', 'title', 'Ryco Tan Supply - St. Louis', 'notes', '', 'owner', owner, 'resolved', false),
                       jsonb_build_object('id', 'mnt-open-6', 'title', 'Yellow Frog → St. Joseph Wall Patch Update??', 'notes', '', 'owner', owner, 'resolved', false),
                       jsonb_build_object('id', 'mnt-open-7', 'title', 'Hydros overheating', 'notes', '', 'owner', 'Madeline Patterson', 'resolved', false),
                       jsonb_build_object('id', 'mnt-open-8', 'title', 'poly arms/cords', 'notes', '', 'owner', 'Madeline Patterson', 'resolved', false),
                       jsonb_build_object('id', 'mnt-issue-1', 'title', 'All salons must have locking covers on their thermostats', 'notes', '', 'owner', owner, 'resolved', true, 'resolvedAt', solved_at, 'resolvedSession', null),
                       jsonb_build_object('id', 'mnt-issue-2', 'title', 'Shawnee Poly Red Light Use/Training by staff (arm & head needing replaced multiple times)', 'notes', '', 'owner', owner, 'resolved', true, 'resolvedAt', solved_at, 'resolvedSession', null),
                       jsonb_build_object('id', 'mnt-issue-3', 'title', 'Upcoming Bed Moves/Shuffles/Installs for the rest of the month', 'notes', '', 'owner', owner, 'resolved', true, 'resolvedAt', solved_at, 'resolvedSession', null),
                       jsonb_build_object('id', 'mnt-issue-4', 'title', 'Lee''s Summit Customer Display?? Fixed? No? update....', 'notes', '', 'owner', owner, 'resolved', true, 'resolvedAt', solved_at, 'resolvedSession', null),
                       jsonb_build_object('id', 'mnt-issue-5', 'title', 'Alarm.com locatios', 'notes', '', 'owner', owner, 'resolved', true, 'resolvedAt', solved_at, 'resolvedSession', null),
                       jsonb_build_object('id', 'mnt-issue-6', 'title', 'Lockout/Tagout Supplies to Stores', 'notes', '', 'owner', owner, 'resolved', true, 'resolvedAt', solved_nov18, 'resolvedSession', null),
                       jsonb_build_object('id', 'mnt-issue-7', 'title', 'Maintenance Hiring', 'notes', '', 'owner', 'Marissa Lempka', 'resolved', true, 'resolvedAt', solved_nov18, 'resolvedSession', null))),
         version = cur.version + 1,
         updated_at = now(),
         updated_by = null
   where meeting_key = 'maintenance';

  raise notice 'maintenance: version % kept in history; page is now version %', cur.version, cur.version + 1;
end $$;

-- l10.meeting_members is MEMBERS again (meeting-members-sql.test.ts reads this list). Only maintenance changes.
delete from l10.meeting_members
 where meeting_key = 'maintenance'
   and name not in ('Cory Frasier', 'Jon Baumgarner', 'Caden Bowen', 'Curt Bowen', 'Marissa Lempka', 'Matt Skaggs');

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
  ('stc-sd-three', 'Kaitlyn Mazzei')
) as v(k, n)
where exists (select 1 from l10.meetings m where m.key = v.k)
on conflict (meeting_key, name) do nothing;
