-- Jon's name on the Maintenance L10 is "Jon Baumgartner", as on their Hub account and in Bloom Growth's scorecard export (Pau,
-- 17 Dec 2026). It was loaded as "Jon Baumgarner" (20270106120000), so the attendee list did not match the account.
--
-- 1. l10.meeting_state, maintenance only: the version shown now is kept in l10.meeting_state_history (as every save does),
--    then the owner of "Jon's Vehicle Inventory" is corrected. Nothing else in the page changes: the archived 2022 rock,
--    the saved attendee row and the past Bloom Growth recaps keep the old spelling.
-- 2. l10.meeting_members, maintenance only: the one name is corrected. No role is granted or taken away.
-- It refuses, changing nothing, while a Maintenance meeting is running or if that row is not as expected.
--
-- Rollback: restore the kept version from the meeting's History page, and rename the l10.meeting_members row back.

do $$
declare
  cur l10.meeting_state%rowtype;
  hits int;
  idx int;
begin
  select * into cur from l10.meeting_state where meeting_key = 'maintenance' for update;
  if not found then
    raise exception 'maintenance: no saved page to correct';
  end if;
  if coalesce((cur.data -> 'timer' ->> 'started')::boolean, false) and not coalesce((cur.data -> 'timer' ->> 'ended')::boolean, false) then
    raise exception 'maintenance: a meeting is running, so nothing was changed';
  end if;
  select count(*), min(m.n - 1) into hits, idx
    from jsonb_array_elements(cur.data -> 'scorecard') with ordinality as m(e, n)
   where m.e ->> 'metric' = 'Jon''s Vehicle Inventory' and m.e ->> 'owner' = 'Jon Baumgarner';
  if hits <> 1 then
    raise exception 'maintenance: expected one "Jon''s Vehicle Inventory" row with the old spelling, found %', hits;
  end if;

  insert into l10.meeting_state_history (meeting_key, version, data, saved_at, saved_by)
  values (cur.meeting_key, cur.version, cur.data, cur.updated_at, cur.updated_by);

  update l10.meeting_state
     set data = jsonb_set(cur.data, array['scorecard', idx::text, 'owner'], '"Jon Baumgartner"'::jsonb, false),
         version = cur.version + 1,
         updated_at = now(),
         updated_by = null
   where meeting_key = 'maintenance';
end $$;

delete from l10.meeting_members where meeting_key = 'maintenance' and name = 'Jon Baumgarner';

-- l10.meeting_members is MEMBERS (meeting-members-sql.test.ts reads this list). Only Jon's row is new; the rest are listed
-- again so the test can read the whole list, and "on conflict do nothing" leaves them as they are.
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
  ('crunch', 'Paulyne Camacho')
) as v(k, n)
where exists (select 1 from l10.meetings m where m.key = v.k)
on conflict (meeting_key, name) do nothing;
