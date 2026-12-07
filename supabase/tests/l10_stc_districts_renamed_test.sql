-- STC districts renamed and a departed DM off the L10s (20261228120000). SYNTHETIC accounts only. Run after every L10
-- migration (supabase/tests/run_l10_partner_tests.sh). Every check raises on failure.
--
-- Pau, 7 Dec 2026: "Rachael Dugan is no longer employed with the company. Her district name can be updated to NE
-- Central, Sarahs can be updated to Omaha NE, Shelleys can be renamed Kansas City."
\set ON_ERROR_STOP on
\o /dev/null

-- gone: the departed DM's account (her name on it, her two meeting roles, and an unrelated role that must stay).
-- other: another STC DM, whose role must stay.
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000d1', 'rd-gone@example.test', now()),
  ('00000000-0000-0000-0000-0000000000d2', 'rd-other@example.test', now());
insert into app.person_names (user_id, name) values ('00000000-0000-0000-0000-0000000000d1', 'Rachael Dugan');
insert into app.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000d1', 'meeting_stc_dm'),
  ('00000000-0000-0000-0000-0000000000d1', 'meeting_stc_sd_one'),
  ('00000000-0000-0000-0000-0000000000d1', 'meeting_maintenance'),
  ('00000000-0000-0000-0000-0000000000d2', 'meeting_stc_dm');

-- The STC DM L10 as saved (version 7): two of her metrics among others', her to-do, an issue she added and owns,
-- her attendee row, and a past meeting kept on the page.
insert into l10.meeting_state (meeting_key, data, version) values ('stc-dm', '{
  "scorecard": [
    {"id": "m1", "metric": "Region PTA", "owner": "Madeline Patterson", "goal": "≥ 9", "weeks": [8, 9]},
    {"id": "r1", "metric": "District PTA", "owner": "Rachael Dugan", "goal": "≥ 9", "weeks": [7, null]},
    {"id": "s1", "metric": "District PTA", "owner": "Sarah Cotton", "goal": "≥ 9", "weeks": [9, 9]},
    {"id": "r2", "metric": "District Club Close %", "owner": "Rachael Dugan", "goal": "≥ 30%", "weeks": [31, 29]}
  ],
  "todos": [{"id": "t1", "text": "Call landlord", "owner": "Rachael Dugan"}, {"id": "t2", "text": "Order", "owner": "Sarah Cotton"}],
  "issues": [{"id": "i1", "title": "Manhattan switch to Rachael", "owner": "Rachael Dugan", "addedBy": "Rachael Dugan"}],
  "attendees": [{"id": "att-sarah", "name": "Sarah Cotton", "shared": true, "rating": 9},
                {"id": "att-rachael", "name": "Rachael Dugan", "shared": true, "rating": 9}],
  "meetingHistory": [{"id": "h1", "attendees": [{"name": "Rachael Dugan", "rating": 9}], "todos": [{"text": "GI", "owner": "Rachael Dugan"}]}]
}'::jsonb, 7);
-- The Leadership L10: an issue titled with her first name.
insert into l10.meeting_state (meeting_key, data, version) values ('leadership', '{"issues": [{"id": "l1", "title": "Rachael BCS car- passengers", "owner": "Curt Bowen"}]}'::jsonb, 3);
-- A past recap and a notification.
insert into l10.meeting_recaps (meeting_key, session_id, attendee_count, attendees, open_todos) values ('stc-dm', 'rd-s1', 2,
  '[{"name": "Sarah Cotton", "rating": 9}, {"name": "Rachael Dugan", "rating": 9}]', '[{"id": "x", "text": "GI", "owner": "Rachael Dugan"}]');
insert into app.notifications (recipient, kind, meeting_key, excerpt, actor_name) values
  ('00000000-0000-0000-0000-0000000000d2', 'issue_added', 'stc-dm', 'Manhattan switch to Rachael', 'Rachael Dugan');

-- The migration already ran with no such account or meeting; run it again now that there are (it is safe to re-run).
\ir ../migrations/20261228120000_l10_stc_districts_renamed.sql

do $$
declare got text;
begin
  select string_agg(name, ' | ' order by key) into got from l10.meetings where key like 'stc-sd-%';
  if got is distinct from 'NE Central SD L10 | Kansas City SD L10 | Omaha NE SD L10' then raise exception 'names: %', got; end if;
  select team into got from l10.meetings where key = 'stc-sd-two';
  if got is distinct from 'STC Salon Directors · Omaha NE district' then raise exception 'team: %', got; end if;
  if exists (select 1 from l10.meeting_members where name = 'Rachael Dugan') then raise exception 'Rachael Dugan still listed'; end if;
  if not exists (select 1 from l10.meeting_members where meeting_key = 'stc-sd-one' and name = 'Kivryn Belville') then raise exception 'NE Central lost its SDs'; end if;
  if (select count(*) from l10.meeting_members where meeting_key = 'stc-dm') <> 2 then raise exception 'stc-dm members'; end if;
  select string_agg(role::text, ',' order by role::text) into got from app.user_roles where user_id = '00000000-0000-0000-0000-0000000000d1';
  if got is distinct from 'meeting_maintenance' then raise exception 'departed roles left: %', got; end if;
  if not exists (select 1 from app.user_roles where user_id = '00000000-0000-0000-0000-0000000000d2' and role = 'meeting_stc_dm') then raise exception 'other DM lost her role'; end if;
  if l10.user_can_open('00000000-0000-0000-0000-0000000000d1', 'stc-sd-one') then raise exception 'departed DM still opens NE Central'; end if;
end $$;

-- Pau: "Reassign Rachael's 5 STC DM L10 metrics to Madeline. Don't delete them; keep all history", then "make sure
-- we dont mention her anymore". Her items are Madeline's, in place, with their values; her attendee row is gone; every
-- other mention reads "Former DM"; ids are unchanged; the old version is kept in history.
do $$
declare d jsonb; v integer; old jsonb; t text;
begin
  select data, version into d, v from l10.meeting_state where meeting_key = 'stc-dm';
  if v <> 8 then raise exception 'version: %', v; end if;
  if d::text ~* 'rachael|dugan' then raise exception 'her name is still on the page: %', d; end if;
  if (select string_agg(r ->> 'id' || '=' || (r ->> 'metric') || '/' || (r ->> 'owner'), ', ' order by ord) from jsonb_array_elements(d -> 'scorecard') with ordinality x(r, ord))
     is distinct from 'm1=Region PTA/Madeline Patterson, r1=District PTA (NE Central)/Madeline Patterson, s1=District PTA/Sarah Cotton, r2=District Club Close % (NE Central)/Madeline Patterson' then
    raise exception 'scorecard: %', d -> 'scorecard';
  end if;
  if d #> '{scorecard,1,weeks}' <> '[7, null]'::jsonb or d #>> '{scorecard,3,goal}' <> '≥ 30%' then raise exception 'values changed'; end if;
  if d #>> '{todos,0,owner}' <> 'Madeline Patterson' or d #>> '{todos,1,owner}' <> 'Sarah Cotton' then raise exception 'todos: %', d -> 'todos'; end if;
  if d #>> '{issues,0,owner}' <> 'Madeline Patterson' or d #>> '{issues,0,addedBy}' <> 'Former DM' or d #>> '{issues,0,title}' <> 'Manhattan switch to former DM' then
    raise exception 'issue: %', d -> 'issues';
  end if;
  if d -> 'attendees' <> '[{"id": "att-sarah", "name": "Sarah Cotton", "shared": true, "rating": 9}]'::jsonb then raise exception 'attendees: %', d -> 'attendees'; end if;
  if d #>> '{meetingHistory,0,attendees,0,name}' <> 'Former DM' or d #>> '{meetingHistory,0,todos,0,owner}' <> 'Former DM' then raise exception 'past meeting: %', d -> 'meetingHistory'; end if;
  select data into old from l10.meeting_state_history where meeting_key = 'stc-dm' and version = 7;
  if old #>> '{scorecard,1,owner}' is distinct from 'Rachael Dugan' then raise exception 'version 7 not kept in history'; end if;
  if (select count(*) from l10.meeting_state_history where meeting_key = 'stc-dm') <> 1 then raise exception 'history rows'; end if;
  -- The Leadership L10's issue title.
  select data, version into d, v from l10.meeting_state where meeting_key = 'leadership';
  if v <> 4 or d #>> '{issues,0,title}' <> 'Former DM BCS car- passengers' or d #>> '{issues,0,owner}' <> 'Curt Bowen' then raise exception 'leadership: % %', v, d; end if;
  -- The recap and the notification.
  select attendees::text || open_todos::text into t from l10.meeting_recaps where session_id = 'rd-s1';
  if t ~* 'rachael' or (select attendee_count from l10.meeting_recaps where session_id = 'rd-s1') <> 2
     or (select attendees #>> '{1,name}' from l10.meeting_recaps where session_id = 'rd-s1') <> 'Former DM' then raise exception 'recap: %', t; end if;
  if exists (select 1 from app.notifications where coalesce(actor_name, '') || excerpt ~* 'rachael') then raise exception 'a notification still names her'; end if;
  if (select actor_name || ' | ' || excerpt from app.notifications where recipient = '00000000-0000-0000-0000-0000000000d2') <> 'Former DM | Manhattan switch to former DM' then
    raise exception 'notification text';
  end if;
end $$;

-- Running it once more changes nothing: same versions, no new history.
\ir ../migrations/20261228120000_l10_stc_districts_renamed.sql
do $$ begin
  if (select version from l10.meeting_state where meeting_key = 'stc-dm') <> 8 then raise exception 're-run bumped the version'; end if;
  if (select version from l10.meeting_state where meeting_key = 'leadership') <> 4 then raise exception 're-run bumped leadership'; end if;
  if (select count(*) from l10.meeting_state_history) <> 2 then raise exception 're-run wrote history'; end if;
end $$;
