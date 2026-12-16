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
--      scorecard, rocks, headlines   empty (the meeting has none; nothing is invented)
--      todos                          its three open to-dos, owned by Cory Frasier
--      issues                         "Recently solved": its five issues solved 12/02/2026 (Cory Frasier), and the two
--                                     solved 11/18/2026 (Lockout/Tagout Supplies, Cory Frasier; Maintenance Hiring,
--                                     Marissa Lempka). Bloom's reminder-email "overdue to-dos" were its own samples: not added.
--      attendees                      cleared (the page lists the meeting's members; Lovable's three sample rows go)
--    Everything else in the document (weekEndings, weekCount, cascade, vto, seats) is kept as it is.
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
                     'scorecard', '[]'::jsonb,
                     'rocks', '[]'::jsonb,
                     'headlines', '[]'::jsonb,
                     'todos', jsonb_build_array(
                       jsonb_build_object('id', 'mnt-todo-1', 'text', 'Replace Camera @ 27th Street (S. Hallway looking west)', 'owner', owner, 'due', '12/30/2026', 'dueDate', '2026-12-30', 'done', false),
                       jsonb_build_object('id', 'mnt-todo-2', 'text', 'Replace Lobby Camera at STC-Kearney (Older Camera-Interference)', 'owner', owner, 'due', '12/30/2026', 'dueDate', '2026-12-30', 'done', false),
                       jsonb_build_object('id', 'mnt-todo-3', 'text', 'Remove Corner Seats & Repair/Paint Walls in Rooms 18-20 @ Omaha-Center', 'owner', owner, 'due', '01/31/2027', 'dueDate', '2027-01-31', 'done', false)),
                     'issues', jsonb_build_array(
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
