-- SD L10 access (Madeline, 7 Dec 2026: "can you please give sarah cotton access all SD L10 meetings in ask sunny, and
-- remove Sydney young as a user on NE Central?").
--
-- 1. Sarah Cotton (Omaha NE's DM) opens every STC SD L10, in the Hub and in Ask Sunny: her account gets the NE Central
--    and Kansas City meeting roles (meeting_stc_sd_one, meeting_stc_sd_three). She already holds meeting_stc_sd_two.
--    She is not added to those two meetings' attendee lists (MEMBERS), so their round-robin and ratings are unchanged.
-- 2. Sydney Young is off the NE Central SD L10: off l10.meeting_members (MEMBERS in src/lib/meetings/config.ts) and her
--    account loses meeting_stc_sd_one, so it neither opens the meeting nor hears of time changes. Her saved segue row
--    stays in the page, hidden (doc.ts keepHiddenAttendees); nothing she wrote is changed.
-- Accounts are found by name: app.person_names.name_key, or the account's display name (Sydney Young's account has no
-- person_names row; checked on the Hub project, 7 Dec 2026: one account each). NOTICEs give the counts.

do $$
declare n integer;
begin
  insert into app.user_roles (user_id, role)
  select u.id, r.role
    from auth.users u
    cross join (values ('meeting_stc_sd_one'), ('meeting_stc_sd_three')) as r(role)
   where u.id in (select pn.user_id from app.person_names pn where pn.name_key = 'sarah cotton')
      or lower(btrim(coalesce(l10.display_name_known(u.id), ''))) = 'sarah cotton'
  on conflict (user_id, role) do nothing;
  get diagnostics n = row_count;
  raise notice 'Sarah Cotton: % SD L10 role(s) granted', n;

  delete from app.user_roles ur
   where ur.role = 'meeting_stc_sd_one'
     and (ur.user_id in (select pn.user_id from app.person_names pn where pn.name_key = 'sydney young')
          or lower(btrim(coalesce(l10.display_name_known(ur.user_id), ''))) = 'sydney young');
  get diagnostics n = row_count;
  raise notice 'Sydney Young: % NE Central role(s) removed', n;
end $$;

-- l10.meeting_members is MEMBERS again (meeting-members-sql.test.ts reads this list).
delete from l10.meeting_members;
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
  ('maintenance', 'Curt Bowen'),
  ('maintenance', 'Marissa Lempka'),
  ('maintenance', 'Madeline Patterson'),
  ('maintenance', 'Jon'),
  ('maintenance', 'Caden'),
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
where exists (select 1 from l10.meetings m where m.key = v.k);
