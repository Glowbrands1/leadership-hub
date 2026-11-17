-- The BCS GM L10 in Ask Bubbles and the STC SD L10s in Ask Sunny (20261207120000). SYNTHETIC data only.
\set ON_ERROR_STOP on
\o /dev/null

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000d1', 'dm.one@example.test'),
  ('00000000-0000-0000-0000-0000000000d2', 'dm.two@example.test'),
  ('00000000-0000-0000-0000-0000000000d3', 'gm@example.test'),
  ('00000000-0000-0000-0000-0000000000d4', 'owner@example.test');
update auth.users set email_confirmed_at = now() - interval '30 days';
insert into app.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000d1', 'meeting_stc_dm'),
  ('00000000-0000-0000-0000-0000000000d1', 'meeting_stc_sd_one'),
  ('00000000-0000-0000-0000-0000000000d2', 'meeting_stc_sd_two'),
  ('00000000-0000-0000-0000-0000000000d3', 'meeting_bcs_gm'),
  ('00000000-0000-0000-0000-0000000000d4', 'hub_admin');

set role service_role;
do $$
declare keys jsonb;
begin
  -- Each DM sees the DM L10 and her own district only; another district is refused like a missing meeting.
  keys := (select jsonb_agg(m ->> 'key' order by m ->> 'key') from jsonb_array_elements(public.l10_partner_whoami('ask-sunny', 'dm.one@example.test') -> 'meetings') m);
  if keys <> '["stc-dm", "stc-sd-one"]' then raise exception 'dm.one sees %', keys; end if;
  begin perform public.l10_partner_load_meeting('ask-sunny', 'dm.one@example.test', 'stc-sd-two'); raise exception 'dm.one opened another district';
  exception when sqlstate '42501' then null; end;
  -- Each district is its own record: a save on one leaves the others empty.
  perform public.l10_partner_save_meeting('ask-sunny', 'dm.one@example.test', 'stc-sd-one', 0, '{"issues":[{"id":"i1","title":"District one issue","notes":"","resolved":false}]}');
  if (public.l10_partner_load_meeting('ask-sunny', 'dm.two@example.test', 'stc-sd-two') -> 'data') ? 'issues' then raise exception 'districts share a record'; end if;
  -- The GM L10 opens in Ask Bubbles for its role, never in Ask Sunny; the SD L10s never in Ask Bubbles.
  if not (public.l10_partner_whoami('ask-bubbles', 'gm@example.test') -> 'meetings') @> '[{"key":"bcs-gm"}]' then raise exception 'gm has no GM L10 tab'; end if;
  begin perform public.l10_partner_load_meeting('ask-sunny', 'gm@example.test', 'bcs-gm'); raise exception 'ask-sunny opened bcs-gm';
  exception when sqlstate '42501' then null; end;
  begin perform public.l10_partner_load_meeting('ask-bubbles', 'owner@example.test', 'stc-sd-one'); raise exception 'ask-bubbles opened an SD L10';
  exception when sqlstate '42501' then null; end;
  -- A hub admin (the owner) sees every allowlisted meeting in each app.
  keys := (select jsonb_agg(m ->> 'key' order by m ->> 'key') from jsonb_array_elements(public.l10_partner_whoami('ask-sunny', 'owner@example.test') -> 'meetings') m);
  if keys <> '["stc-dm", "stc-sd-one", "stc-sd-three", "stc-sd-two"]' then raise exception 'owner sees % in ask-sunny', keys; end if;
  keys := (select jsonb_agg(m ->> 'key' order by m ->> 'key') from jsonb_array_elements(public.l10_partner_whoami('ask-bubbles', 'owner@example.test') -> 'meetings') m);
  if keys <> '["bcs-dm", "bcs-gm"]' then raise exception 'owner sees % in ask-bubbles', keys; end if;
end $$;
reset role;

-- No Reference on the four: a stored Business Plan is left out of reads and kept on save.
do $$ begin
  if not (l10.reference_hidden('bcs-gm') and l10.reference_hidden('stc-sd-one') and l10.reference_hidden('stc-sd-two') and l10.reference_hidden('stc-sd-three')) then raise exception 'reference shown'; end if;
  if l10.reference_hidden('leadership') or l10.reference_hidden('maintenance') then raise exception 'reference hidden too widely'; end if;
end $$;
\o
select 'l10 gm / sd meetings tests passed';
