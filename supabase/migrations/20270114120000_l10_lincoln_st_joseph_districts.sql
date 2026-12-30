-- The Lincoln salons join the Omaha NE SD L10 and St. Joseph leaves it (Madeline, 28 Dec 2026: "Sarah Cotton is no longer
-- overseeing St Joseph in her district and needs the 3 Lincoln stores added to her district. This should be updated on
-- reporting, L10 scorecard, etc."). RUN IT BETWEEN MEETINGS, FOR THE WEEK OF 4 JAN 2027: it moves the pages as they are
-- when it runs. December's recaps are not touched.
--
-- 1. Scorecard rows move with their history: Lincoln 27th, O Street and Pine Lake from NE Central to Omaha NE (owner Sarah
--    Cotton); St. Joseph from Omaha NE to Kansas City (owner Madeline Patterson, who covers it). Values are matched to the
--    new page by week ending, so a week is never read under another week's heading. Every page is saved the way an app save
--    is: the version it replaces is kept in l10.meeting_state_history and the version goes up by one.
-- 2. Attendees follow their salon: Brandi Algya, Kateryna Wiggam and Taylor Garcia to Omaha NE, Kylie Burt to Kansas City,
--    on l10.meeting_members (MEMBERS in config.ts) and by role. Nobody else's access changes.
-- 3. The Crunch and JBA HR L10s are archived (Marissa, 28 Dec 2026: they "can just go away"). Nothing is deleted; a hub
--    admin restores them on the meetings page.
-- Running it twice changes nothing more.
--
-- Rollback: put back data from l10.meeting_state_history for the three pages (as a new version), the previous member list
-- (20270110120000), the four people's roles, and delete the two l10.meeting_archive rows.

update l10.meetings set description = 'Manhattan, Grand Island and Kearney.' where key = 'stc-sd-one';
update l10.meetings set description = 'Omaha Maple, Omaha Center, Omaha Pacific, Lincoln O Street, Lincoln 27th, Lincoln Pine Lake, Liberty and Wornall.' where key = 'stc-sd-two';
update l10.meetings set description = 'Lawrence, Overland Park, Shawnee and St. Joseph.' where key = 'stc-sd-three';

-- A page saved with a new scorecard, as an app save is.
create or replace function pg_temp.sd_save(p_key text, p_scorecard jsonb) returns void language plpgsql as $f$
begin
  insert into l10.meeting_state_history (meeting_key, version, data, saved_at, saved_by)
  select meeting_key, version, data, updated_at, updated_by from l10.meeting_state where meeting_key = p_key;
  update l10.meeting_state
     set data = jsonb_set(data, '{scorecard}', p_scorecard), version = version + 1, updated_at = now(), updated_by = null
   where meeting_key = p_key;
end $f$;

create or replace function pg_temp.sd_move(p_from text, p_to text, p_stores text[], p_owner text) returns integer language plpgsql as $f$
declare src jsonb; dst jsonb; stay jsonb; moved jsonb;
begin
  perform 1 from l10.meeting_state where meeting_key in (p_from, p_to) order by meeting_key for update;
  select data into src from l10.meeting_state where meeting_key = p_from;
  select data into dst from l10.meeting_state where meeting_key = p_to;
  if src is null or dst is null then return 0; end if;
  -- A figure for a week the other page does not have would be lost: stop, and nothing in this file is applied.
  if exists (
    select 1 from jsonb_array_elements(coalesce(src -> 'scorecard', '[]'::jsonb)) r, jsonb_array_elements(r -> 'weeks') with ordinality w(v, i)
     where split_part(r ->> 'metric', ' · ', 1) = any (p_stores) and w.v <> 'null'::jsonb
       and not coalesce(dst -> 'weekEndings', '[]'::jsonb) @> jsonb_build_array(src -> 'weekEndings' -> (w.i::int - 1))) then
    raise exception 'the weeks on % are not all on %', p_from, p_to;
  end if;

  select coalesce(jsonb_agg(r order by o) filter (where not (split_part(r ->> 'metric', ' · ', 1) = any (p_stores))), '[]'::jsonb),
         jsonb_agg(
           r || jsonb_build_object('owner', p_owner, 'weeks', (
             select coalesce(jsonb_agg(coalesce(
                      (select r -> 'weeks' -> (s.i::int - 1)
                         from jsonb_array_elements(coalesce(src -> 'weekEndings', '[]'::jsonb)) with ordinality s(e, i)
                        where s.e = d.e limit 1), 'null'::jsonb) order by d.i), '[]'::jsonb)
               from jsonb_array_elements(coalesce(dst -> 'weekEndings', '[]'::jsonb)) with ordinality d(e, i)))
           order by o) filter (where split_part(r ->> 'metric', ' · ', 1) = any (p_stores))
    into stay, moved
    from jsonb_array_elements(coalesce(src -> 'scorecard', '[]'::jsonb)) with ordinality x(r, o);
  if moved is null then return 0; end if;

  perform pg_temp.sd_save(p_from, stay);
  perform pg_temp.sd_save(p_to, coalesce(dst -> 'scorecard', '[]'::jsonb) || moved);
  return jsonb_array_length(moved);
end $f$;

do $$
begin
  raise notice 'St. Joseph: % scorecard row(s) moved to Kansas City', pg_temp.sd_move('stc-sd-two', 'stc-sd-three', array['St. Joseph'], 'Madeline Patterson');
  raise notice 'Lincoln: % scorecard row(s) moved to Omaha NE',
    pg_temp.sd_move('stc-sd-one', 'stc-sd-two', array['Lincoln O Street', 'Lincoln 27th', 'Lincoln Pine Lake'], 'Sarah Cotton');
end $$;

-- The four people's meeting role follows their salon. Only an account that holds the old role gets the new one.
do $$
declare p record; n integer := 0; c integer;
begin
  for p in select * from (values
      ('Brandi Algya', 'meeting_stc_sd_one', 'meeting_stc_sd_two'), ('Kateryna Wiggam', 'meeting_stc_sd_one', 'meeting_stc_sd_two'),
      ('Taylor Garcia', 'meeting_stc_sd_one', 'meeting_stc_sd_two'), ('Kylie Burt', 'meeting_stc_sd_two', 'meeting_stc_sd_three')) v(name, old, new)
  loop
    insert into app.user_roles (user_id, role)
    select ur.user_id, p.new from app.user_roles ur where ur.role = p.old and l10._user_is_named(ur.user_id, p.name)
    on conflict (user_id, role) do nothing;
    delete from app.user_roles ur where ur.role = p.old and l10._user_is_named(ur.user_id, p.name);
    get diagnostics c = row_count;
    n := n + c;
  end loop;
  raise notice 'SD L10 access: % person(s) moved', n;
end $$;

insert into l10.meeting_archive (meeting_key) select key from l10.meetings where key in ('crunch', 'hr') on conflict (meeting_key) do nothing;

delete from l10.meeting_members
 where (meeting_key = 'stc-sd-one' and name in ('Brandi Algya', 'Kateryna Wiggam', 'Taylor Garcia')) or (meeting_key = 'stc-sd-two' and name = 'Kylie Burt');
-- l10.meeting_members is MEMBERS again (meeting-members-sql.test.ts reads this list); rows already there are left as they are.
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
  ('stc-sd-two', 'Brandi Algya'),
  ('stc-sd-two', 'Kateryna Wiggam'),
  ('stc-sd-two', 'Taylor Garcia'),
  ('stc-sd-one', 'Machelle Jewett'),
  ('stc-sd-one', 'Kammala Ruckle'),
  ('stc-sd-one', 'Allison Brandt'),
  ('stc-sd-two', 'Sarah Cotton'),
  ('stc-sd-two', 'Savana Sonier'),
  ('stc-sd-two', 'Courtnee Bond'),
  ('stc-sd-two', 'Erin Nelson'),
  ('stc-sd-two', 'Kristin Foltz'),
  ('stc-sd-two', 'Kailey Sejkora'),
  ('stc-sd-three', 'Kylie Burt'),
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
  -- Someone taken off a list since (a hub admin, or the Woven job of 30 Dec 2026) is not put back.
  and not exists (select 1 from l10.attendee_removals r where r.meeting_key = v.k and r.name = v.n)
on conflict (meeting_key, name) do nothing;
