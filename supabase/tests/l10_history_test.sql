-- L10 version history wrappers (DRAFT migration 20261120120000_l10_history_screen.sql). Synthetic users only.
-- Every check raises on failure.
\set ON_ERROR_STOP on

-- The runner chain does not include the salon migrations, so provide the one table the wrappers read names from.
create table if not exists app.profiles (user_id uuid primary key references auth.users (id) on delete cascade, display_name text not null);
revoke all on app.profiles from public, anon, authenticated;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000c1', 'h-lead@example.com'),
  ('00000000-0000-0000-0000-0000000000c2', 'h-stc@example.com'),
  ('00000000-0000-0000-0000-0000000000c3', 'h-nobody@example.com'),
  ('00000000-0000-0000-0000-0000000000c4', 'h-admin@example.com');
insert into app.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000c1', 'meeting_leadership'),
  ('00000000-0000-0000-0000-0000000000c2', 'meeting_stc_dm'),
  ('00000000-0000-0000-0000-0000000000c4', 'hub_admin');
insert into app.profiles (user_id, display_name) values ('00000000-0000-0000-0000-0000000000c1', 'Pat Example');

create function pg_temp.as_user(uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, false);
end $$;

create function pg_temp.expect_error(stmt text, code text) returns void language plpgsql as $$
begin
  execute stmt;
  raise exception 'expected error % but the statement succeeded: %', code, stmt;
exception when others then
  if sqlstate <> code then raise exception 'expected % but got % (%): %', code, sqlstate, sqlerrm, stmt; end if;
end $$;

-- Setup as the table owner: the starter data (v1) and the Lovable import (v2, current), both written without a signed-in person,
-- as the real import did. The v1 row is already in history because v2 replaced it.
insert into l10.meeting_state_history (meeting_key, version, data, saved_at, saved_by)
  values ('leadership', 1, '{"source":"lovable-starter-data","rocks":["starter"]}', now() - interval '3 days', null);
insert into l10.meeting_state (meeting_key, data, version, updated_at, updated_by)
  values ('leadership', '{"_source":{"from":"lovable","meeting_key":"leadership"},"rocks":["imported"]}', 2, now() - interval '2 days', null);
-- A second meeting with a document nobody from leadership may see.
insert into l10.meeting_state (meeting_key, data, version, updated_by)
  values ('stc-dm', '{"_source":{"from":"lovable"},"secret":"stc only"}', 1, null);

-- 1. A person with no role gets nothing at all: no rows, null, no error that would reveal the meeting exists.
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c3');
do $$ begin
  if (select count(*) from public.l10_history_list('leadership')) <> 0 then raise exception 'no-role user lists history'; end if;
  if public.l10_history_get('leadership', 1) is not null then raise exception 'no-role user reads a version'; end if;
  if public.l10_history_get('leadership', 2) is not null then raise exception 'no-role user reads the current version'; end if;
  if (select count(*) from public.l10_history_range('leadership', 1, 2)) <> 0 then raise exception 'no-role user reads a range'; end if;
end $$;

-- 2. A stc-dm member cannot read leadership history, but reads their own.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
do $$ begin
  if (select count(*) from public.l10_history_list('leadership')) <> 0 then raise exception 'stc user lists leadership history'; end if;
  if public.l10_history_get('leadership', 1) is not null then raise exception 'stc user reads a leadership version'; end if;
  if (select count(*) from public.l10_history_range('leadership', 1, 2)) <> 0 then raise exception 'stc user reads a leadership range'; end if;
  if (select count(*) from public.l10_history_list('stc-dm')) <> 1 then raise exception 'stc user cannot list their own history'; end if;
  if public.l10_history_get('stc-dm', 1)->>'secret' <> 'stc only' then raise exception 'stc user cannot read their own version'; end if;
end $$;

-- 3. A leadership member sees the full list, newest first, with the current version, names, import flags and no bodies.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
do $$ declare r record; n int := 0; begin
  if (select array_agg(version order by version desc) from public.l10_history_list('leadership')) <> array[2, 1] then
    raise exception 'unexpected versions %', (select array_agg(version) from public.l10_history_list('leadership'));
  end if;
  select * into r from public.l10_history_list('leadership') where version = 2;
  if not r.is_current then raise exception 'v2 is the current version'; end if;
  if not r.is_import or r.source <> 'lovable' then raise exception 'v2 is the Lovable import: %', r; end if;
  select * into r from public.l10_history_list('leadership') where version = 1;
  if r.is_current then raise exception 'v1 is not current'; end if;
  if not r.is_import or r.source <> 'lovable-starter-data' then raise exception 'v1 is the starter data: %', r; end if;
  if r.bytes is null or r.bytes <= 0 then raise exception 'size missing'; end if;
  -- The list never carries a document: the column set is fixed.
  select count(*) into n from information_schema.parameters where specific_schema = 'public'
    and specific_name like 'l10_history_list%' and parameter_mode = 'OUT' and parameter_name in ('data', 'doc', 'document');
  if n <> 0 then raise exception 'the list must not return documents'; end if;
end $$;

-- 4. Reading one version returns its document (history and current alike); an unknown version is null.
do $$ begin
  if public.l10_history_get('leadership', 1)->'rocks'->>0 <> 'starter' then raise exception 'v1 body'; end if;
  if public.l10_history_get('leadership', 2)->'rocks'->>0 <> 'imported' then raise exception 'v2 body'; end if;
  if public.l10_history_get('leadership', 99) is not null then raise exception 'unknown version must be null'; end if;
  if (select count(*) from public.l10_history_range('leadership', 1, 2)) <> 2 then raise exception 'range returns both versions'; end if;
end $$;
select pg_temp.expect_error($$select * from public.l10_history_range('leadership', 1, 40)$$, '22023');

-- 5. A person's save adds history: their name shows, the import flag is only on the first marked version, and a later edit
--    of an imported document (still carrying the marker) is not called an import.
do $$ declare r jsonb; begin
  r := public.l10_save_meeting('leadership', 2, '{"_source":{"from":"lovable","meeting_key":"leadership"},"rocks":["edited"]}');
  if (r->>'version')::int <> 3 then raise exception 'save is version 3'; end if;
end $$;
do $$ declare r record; begin
  if (select array_agg(version order by version desc) from public.l10_history_list('leadership')) <> array[3, 2, 1] then
    raise exception 'history after save %', (select array_agg(version) from public.l10_history_list('leadership'));
  end if;
  select * into r from public.l10_history_list('leadership') where version = 3;
  if r.saved_by_name <> 'Pat Example' then raise exception 'saver name %', r.saved_by_name; end if;
  if r.is_import then raise exception 'a person''s edit is not an import'; end if;
  if not r.is_current then raise exception 'v3 is now current'; end if;
  select * into r from public.l10_history_list('leadership') where version = 2;
  if r.is_current or not r.is_import then raise exception 'v2 is now history and still the import: %', r; end if;
  if public.l10_history_get('leadership', 3)->'rocks'->>0 <> 'edited' then raise exception 'v3 body'; end if;
end $$;

-- 6. Paging: p_before_version and p_limit.
do $$ begin
  if (select array_agg(version order by version desc) from public.l10_history_list('leadership', 1, null)) <> array[3] then raise exception 'limit 1'; end if;
  if (select array_agg(version order by version desc) from public.l10_history_list('leadership', 5, 3)) <> array[2, 1] then raise exception 'before 3'; end if;
end $$;

-- 7. A hub admin can read every meeting's history.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c4');
do $$ begin
  if (select count(*) from public.l10_history_list('leadership')) <> 3 then raise exception 'admin lists leadership'; end if;
  if (select count(*) from public.l10_history_list('stc-dm')) <> 1 then raise exception 'admin lists stc-dm'; end if;
  if public.l10_history_get('stc-dm', 1)->>'secret' <> 'stc only' then raise exception 'admin reads stc'; end if;
end $$;

-- 8. The wrappers are not callable signed out, and history is still append-only.
reset role;
set role anon;
select pg_temp.expect_error($$select * from public.l10_history_list('leadership')$$, '42501');
select pg_temp.expect_error($$select public.l10_history_get('leadership', 1)$$, '42501');
reset role;
select pg_temp.expect_error($$update l10.meeting_state_history set data = '{}' where meeting_key = 'leadership'$$, '55000');
select pg_temp.expect_error($$delete from l10.meeting_state_history where meeting_key = 'leadership'$$, '55000');

select 'l10 history tests passed';
