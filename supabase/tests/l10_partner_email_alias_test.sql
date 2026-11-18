-- Partner email aliases (20261206120000). SYNTHETIC data only. Every check raises on failure.
\set ON_ERROR_STOP on
\o /dev/null

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000e1', 'owner@hub.test'),
  ('00000000-0000-0000-0000-0000000000e2', 'other@example.test');
update auth.users set email_confirmed_at = now() - interval '30 days';
insert into app.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000000e1', 'hub_admin'), ('00000000-0000-0000-0000-0000000000e2', 'meeting_stc_dm');

do $$ begin
  -- Before the alias: the other address finds nobody.
  if l10._partner_user('Owner@App.test') is not null then raise exception 'alias matched before it was added'; end if;
  insert into app.user_email_aliases (email, user_id, note) values ('owner@app.test', '00000000-0000-0000-0000-0000000000e1', 'test');
  -- After: case and spaces do not matter, and the own email still works.
  if l10._partner_user(' Owner@App.test ') is distinct from '00000000-0000-0000-0000-0000000000e1' then raise exception 'alias not matched'; end if;
  if l10._partner_user('owner@hub.test') is distinct from '00000000-0000-0000-0000-0000000000e1' then raise exception 'own email no longer matched'; end if;
  -- An alias that is also another account's own email matches nobody.
  insert into app.user_email_aliases (email, user_id) values ('other@example.test', '00000000-0000-0000-0000-0000000000e1');
  if l10._partner_user('other@example.test') is not null then raise exception 'ambiguous alias matched'; end if;
  -- A banned account is not matched through its alias either.
  update auth.users set banned_until = now() + interval '1 day' where id = '00000000-0000-0000-0000-0000000000e1';
  if l10._partner_user('owner@app.test') is not null then raise exception 'banned account matched by alias'; end if;
  update auth.users set banned_until = null where id = '00000000-0000-0000-0000-0000000000e1';
end $$;

-- The table is closed to every API role, and the alias reaches the partner API.
set role authenticated;
do $$ begin
  begin perform 1 from app.user_email_aliases; raise exception 'authenticated can read aliases'; exception when insufficient_privilege then null; end;
end $$;
reset role;
set role service_role;
do $$ begin
  begin perform 1 from app.user_email_aliases; raise exception 'service_role can read aliases'; exception when insufficient_privilege then null; end;
  if not (public.l10_partner_whoami('ask-sunny', 'owner@app.test') -> 'meetings') @> '[{"key":"stc-dm"}]' then raise exception 'whoami by alias misses stc-dm'; end if;
end $$;
reset role;
