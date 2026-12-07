-- STC districts renamed by area, and Rachael Dugan off the L10s (Pau, 7 Dec 2026: "Rachael Dugan is no longer employed
-- with the company. Her district name can be updated to NE Central, Sarahs can be updated to Omaha NE, Shelleys can be
-- renamed Kansas City").
--
-- 1. The three STC SD L10s are named by area, not by DM: NE Central (was Rachael's), Omaha NE (was Sarah's) and
--    Kansas City (was Shelley's). Keys, salons, schedules and meeting content are unchanged. Ask Sunny's notes follow.
-- 2. l10.meeting_members is MEMBERS again (src/lib/meetings/config.ts): Rachael Dugan is off the STC DM L10 and the
--    NE Central SD L10. meeting-members-sql.test.ts reads this file's list.
-- 3. Her account loses its meeting roles (meeting_stc_dm, meeting_stc_sd_one), so it opens no L10 and is told of no
--    time change. Nothing she worked on is deleted (see 4 and 5).
--    Her account is found by app.person_names.name_key = 'rachael dugan' (checked on the Hub project, 7 Dec 2026: one
--    account, which also carries the alias 'rachael'). A NOTICE says how many roles were removed.
-- 4. Pau, 7 Dec 2026: "Reassign Rachael's 5 STC DM L10 metrics to Madeline. Don't delete them; keep all history",
--    then "make sure we dont mention her anymore". Every L10 page that names her is saved again, as an app save is:
--    the version it replaces goes to l10.meeting_state_history (append-only, kept as it was) and the version goes up
--    by one, so a page still open on the old version is refused and reloads (nothing is overwritten). On each page:
--      - what she owns now (scorecard rows, to-dos, issues, rocks) is Madeline Patterson's; on the STC DM L10 her
--        5 metrics also say which district they are for: "District PTA (NE Central)" (on the Hub, 7 Dec 2026: YOY
--        Revenue Comp %, District PTA, District Productivity %, District Avg: Unique Spa Tanner % of Total Unique,
--        District Club Close %). Weekly values and goals are unchanged;
--      - her row in the page's attendee list goes;
--      - anywhere else (who added an issue, past meetings kept on the page, text such as an issue's title) her name
--        reads "Former DM".
--    A NOTICE says how many pages and metrics changed.
-- 5. Past meeting recaps (attendees, to-dos, solved issues, notes) and notifications (who did it, the excerpt) read
--    "Former DM" in place of her name. Counts, ratings and dates are unchanged. NOTICEs say how many rows.
-- Not changed: the page versions already in l10.meeting_state_history (append-only by design), and her account
-- itself (its profile name): disable the account in Supabase Auth.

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

-- Her name in a piece of text: "Rachael Dugan" and "Rachael" read "Former DM" ("former DM" inside a sentence).
create or replace function pg_temp.rd_text(t text) returns text language sql immutable as $f$
  select regexp_replace(regexp_replace(regexp_replace(t, '\mRachael Dugan\M', 'Former DM', 'gi'), '^Rachael\M', 'Former DM', 'i'), '\mRachael\M', 'former DM', 'gi')
$f$;

-- A page or record without her name. live: the page's current items (owner -> Madeline, her attendee row dropped);
-- otherwise a record of the past (every mention -> "Former DM"). Ids are never changed.
create or replace function pg_temp.rd_scrub(j jsonb, live boolean) returns jsonb language plpgsql immutable as $f$
declare k text; v jsonb; o jsonb; e jsonb;
begin
  case jsonb_typeof(j)
  when 'object' then
    o := '{}'::jsonb;
    for k, v in select * from jsonb_each(j) loop
      if k = 'id' then o := o || jsonb_build_object(k, v);
      elsif live and k = 'owner' and v #>> '{}' = 'Rachael Dugan' then o := o || jsonb_build_object(k, 'Madeline Patterson');
      elsif live and k = 'meetingHistory' then o := o || jsonb_build_object(k, pg_temp.rd_scrub(v, false));
      else o := o || jsonb_build_object(k, pg_temp.rd_scrub(v, live));
      end if;
    end loop;
    return o;
  when 'array' then
    o := '[]'::jsonb;
    for e in select * from jsonb_array_elements(j) loop
      if live and jsonb_typeof(e) = 'object' and e ->> 'name' = 'Rachael Dugan' and e ? 'shared' then continue; end if;
      o := o || jsonb_build_array(pg_temp.rd_scrub(e, live));
    end loop;
    return o;
  when 'string' then return to_jsonb(pg_temp.rd_text(j #>> '{}'));
  else return j;
  end case;
end $f$;

do $$
declare cur record; d jsonb; pages integer := 0; moved integer := 0; n integer;
begin
  for cur in select * from l10.meeting_state where data::text ~* 'rachael' order by meeting_key for update loop
    d := cur.data;
    if cur.meeting_key = 'stc-dm' then
      select count(*) into n from jsonb_array_elements(coalesce(d -> 'scorecard', '[]'::jsonb)) r where r ->> 'owner' = 'Rachael Dugan';
      moved := moved + n;
      if n > 0 then
        d := jsonb_set(d, '{scorecard}', (
          select jsonb_agg(case when x.r ->> 'owner' = 'Rachael Dugan' and x.r ->> 'metric' !~ '\(NE Central\)$'
                                then jsonb_set(x.r, '{metric}', to_jsonb((x.r ->> 'metric') || ' (NE Central)')) else x.r end order by x.ord)
            from jsonb_array_elements(d -> 'scorecard') with ordinality as x(r, ord)));
      end if;
    end if;
    d := pg_temp.rd_scrub(d, true);
    if d is distinct from cur.data then
      insert into l10.meeting_state_history (meeting_key, version, data, saved_at, saved_by)
      values (cur.meeting_key, cur.version, cur.data, cur.updated_at, cur.updated_by);
      update l10.meeting_state set data = d, version = cur.version + 1, updated_at = now(), updated_by = null
       where meeting_key = cur.meeting_key;
      pages := pages + 1;
    end if;
  end loop;
  raise notice 'L10 pages: % page(s) saved without her name; % STC DM L10 metric(s) moved to Madeline Patterson', pages, moved;
end $$;

do $$
declare n integer;
begin
  update l10.meeting_recaps
     set attendees = pg_temp.rd_scrub(attendees, false),
         open_todos = pg_temp.rd_scrub(open_todos, false),
         resolved_issues = pg_temp.rd_scrub(resolved_issues, false),
         cascade = pg_temp.rd_text(cascade),
         notes = pg_temp.rd_text(notes)
   where (attendees::text || coalesce(open_todos::text, '') || coalesce(resolved_issues::text, '') || coalesce(cascade, '') || coalesce(notes, '')) ~* 'rachael';
  get diagnostics n = row_count;
  raise notice 'Meeting recaps: % recap(s) now read Former DM', n;
  update app.notifications
     set actor_name = pg_temp.rd_text(actor_name), excerpt = pg_temp.rd_text(excerpt)
   where coalesce(actor_name, '') ~* 'rachael' or excerpt ~* 'rachael';
  get diagnostics n = row_count;
  raise notice 'Notifications: % now read Former DM', n;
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
