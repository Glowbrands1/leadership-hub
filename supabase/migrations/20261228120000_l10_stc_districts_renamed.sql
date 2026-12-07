-- STC districts renamed by area, and Rachael Dugan off the L10s (Pau, 7 Dec 2026: "Rachael Dugan is no longer employed
-- with the company. Her district name can be updated to NE Central, Sarahs can be updated to Omaha NE, Shelleys can be
-- renamed Kansas City").
--
-- 1. The three STC SD L10s are named by area, not by DM: NE Central (was Rachael's), Omaha NE (was Sarah's) and
--    Kansas City (was Shelley's). Keys, salons, schedules and meeting content are unchanged. Ask Sunny's notes follow.
-- 2. l10.meeting_members is MEMBERS again (src/lib/meetings/config.ts): Rachael Dugan is off the STC DM L10 and the
--    NE Central SD L10. meeting-members-sql.test.ts reads this file's list.
-- 3. Her account loses its meeting roles (meeting_stc_dm, meeting_stc_sd_one), so it opens no L10 and is told of no
--    time change. The account itself, and everything she wrote in the meetings (scorecard rows, to-dos, issues), stay.
--    Her account is found by app.person_names.name_key = 'rachael dugan' (checked on the Hub project, 7 Dec 2026: one
--    account, which also carries the alias 'rachael'). A NOTICE says how many roles were removed.
-- 4. Pau, 7 Dec 2026: "Reassign Rachael's 5 STC DM L10 metrics to Madeline. Don't delete them; keep all history." On
--    the STC DM L10's scorecard every row owned by "Rachael Dugan" is owned by "Madeline Patterson" (on the Hub, 7 Dec
--    2026: YOY Revenue Comp %, District PTA, District Productivity %, District Avg: Unique Spa Tanner % of Total Unique,
--    District Club Close %). Saved as an app save is: the version it replaces goes to l10.meeting_state_history and
--    the version goes up by one, so a page still open on the old version is refused and reloads (nothing is
--    overwritten). Weekly values, goals and every other part of the meeting are unchanged. A NOTICE says how many.

update l10.meetings set name = 'NE Central SD L10',  team = 'STC Salon Directors · NE Central district'  where key = 'stc-sd-one';
update l10.meetings set name = 'Omaha NE SD L10',    team = 'STC Salon Directors · Omaha NE district'    where key = 'stc-sd-two';
update l10.meetings set name = 'Kansas City SD L10', team = 'STC Salon Directors · Kansas City district' where key = 'stc-sd-three';

update l10.partner_meetings set note = 'Ask Sunny: STC SD L10 (NE Central district)'  where partner_id = 'ask-sunny' and meeting_key = 'stc-sd-one';
update l10.partner_meetings set note = 'Ask Sunny: STC SD L10 (Omaha NE district)'    where partner_id = 'ask-sunny' and meeting_key = 'stc-sd-two';
update l10.partner_meetings set note = 'Ask Sunny: STC SD L10 (Kansas City district)' where partner_id = 'ask-sunny' and meeting_key = 'stc-sd-three';

do $$
declare n integer;
begin
  delete from app.user_roles ur
   where ur.role in ('meeting_stc_dm', 'meeting_stc_sd_one')
     and ur.user_id in (select pn.user_id from app.person_names pn where pn.name_key = 'rachael dugan');
  get diagnostics n = row_count;
  raise notice 'Rachael Dugan: % meeting role(s) removed (name_key rachael dugan, % account(s))', n,
    (select count(distinct pn.user_id) from app.person_names pn where pn.name_key = 'rachael dugan');
end $$;

do $$
declare cur l10.meeting_state%rowtype; n integer;
begin
  select * into cur from l10.meeting_state where meeting_key = 'stc-dm' for update;
  if not found then
    raise notice 'STC DM L10: nothing saved yet, no metric reassigned';
    return;
  end if;
  select count(*) into n from jsonb_array_elements(coalesce(cur.data -> 'scorecard', '[]'::jsonb)) r where r ->> 'owner' = 'Rachael Dugan';
  if n > 0 then
    insert into l10.meeting_state_history (meeting_key, version, data, saved_at, saved_by)
    values (cur.meeting_key, cur.version, cur.data, cur.updated_at, cur.updated_by);
    update l10.meeting_state
       set data = jsonb_set(cur.data, '{scorecard}', (
             select jsonb_agg(case when x.r ->> 'owner' = 'Rachael Dugan' then jsonb_set(x.r, '{owner}', '"Madeline Patterson"') else x.r end order by x.ord)
               from jsonb_array_elements(cur.data -> 'scorecard') with ordinality as x(r, ord))),
           version = cur.version + 1, updated_at = now(), updated_by = null
     where meeting_key = 'stc-dm';
  end if;
  raise notice 'STC DM L10: % metric(s) reassigned from Rachael Dugan to Madeline Patterson', n;
end $$;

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
  ('stc-sd-one', 'Sydney Young'),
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
