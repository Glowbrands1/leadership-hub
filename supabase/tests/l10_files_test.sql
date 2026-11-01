-- L10 files migration (20261118120000_l10_files.sql). Synthetic users only. Every check raises on failure.
\set ON_ERROR_STOP on

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000b1', 'f-lead@example.com'),
  ('00000000-0000-0000-0000-0000000000b2', 'f-maint@example.com'),
  ('00000000-0000-0000-0000-0000000000b3', 'f-nobody@example.com'),
  ('00000000-0000-0000-0000-0000000000b4', 'f-admin@example.com');
insert into app.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000b1', 'meeting_leadership'),
  ('00000000-0000-0000-0000-0000000000b2', 'meeting_maintenance'),
  ('00000000-0000-0000-0000-0000000000b4', 'hub_admin');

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

-- 1. The bucket is private, 25 MB, five types.
do $$ declare b record; begin
  select * into b from storage.buckets where id = 'l10-files';
  if not found then raise exception 'bucket l10-files missing'; end if;
  if b.public then raise exception 'bucket must be private'; end if;
  if b.file_size_limit <> 26214400 then raise exception 'limit must be 25 MB'; end if;
  if cardinality(b.allowed_mime_types) <> 5 then raise exception 'five allowed types, got %', b.allowed_mime_types; end if;
end $$;

-- 2. The path shape.
do $$ begin
  if not l10.file_path_ok('leadership/abc123/k3j2h1x9-Plan.pdf') then raise exception 'good path refused'; end if;
  if l10.file_path_ok('nosuch/abc123/k3j2h1x9-Plan.pdf') then raise exception 'unknown meeting accepted'; end if;
  if l10.file_path_ok('leadership/abc123/k3j2h1x9-Plan.exe') then raise exception 'exe accepted'; end if;
  if l10.file_path_ok('leadership/../maintenance/k3j2h1x9-Plan.pdf') then raise exception 'traversal accepted'; end if;
  if l10.file_path_ok('leadership/abc123/def/k3j2h1x9-Plan.pdf') then raise exception 'extra folder accepted'; end if;
  if l10.file_path_ok('leadership/abc123/k3j2h1x9-..pdf') then raise exception 'dot dot accepted'; end if;
  if l10.file_path_ok('leadership/abc123/k3j2h1x9-a b.pdf') then raise exception 'space accepted (names are sanitised first)'; end if;
  if l10.file_path_ok('Leadership/abc123/k3j2h1x9-Plan.pdf') then raise exception 'capital key accepted'; end if;
end $$;

-- 3. Adding: only for a meeting you hold the role for, only with a valid path, only in this bucket.
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
insert into storage.objects (bucket_id, name, metadata) values ('l10-files', 'leadership/issue1/k3j2h1x9-Plan.pdf', '{"size": 10}');
select pg_temp.expect_error($$insert into storage.objects (bucket_id, name) values ('l10-files', 'maintenance/issue1/k3j2h1x9-Plan.pdf')$$, '42501');
select pg_temp.expect_error($$insert into storage.objects (bucket_id, name) values ('l10-files', 'leadership/issue1/k3j2h1x9-Plan.exe')$$, '42501');
select pg_temp.expect_error($$insert into storage.objects (bucket_id, name) values ('l10-files', 'leadership/../maintenance/k3j2h1x9-Plan.pdf')$$, '42501');
select pg_temp.expect_error($$insert into storage.objects (bucket_id, name) values ('l10-files', 'nosuch/issue1/k3j2h1x9-Plan.pdf')$$, '42501');
select pg_temp.expect_error($$insert into storage.objects (bucket_id, name) values ('someother-bucket', 'leadership/issue1/k3j2h1x9-Plan.pdf')$$, '42501');

-- 4. Reading: members of that meeting only.
do $$ begin
  if (select count(*) from storage.objects where bucket_id = 'l10-files') <> 1 then raise exception 'member cannot read own meeting file'; end if;
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b2');
do $$ begin
  if (select count(*) from storage.objects where bucket_id = 'l10-files') <> 0 then raise exception 'maintenance member can read a leadership file'; end if;
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b3');
do $$ begin
  if (select count(*) from storage.objects where bucket_id = 'l10-files') <> 0 then raise exception 'a person with no role can read'; end if;
end $$;
select pg_temp.expect_error($$insert into storage.objects (bucket_id, name) values ('l10-files', 'leadership/issue2/k3j2h1x9-Other.pdf')$$, '42501');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b4');
do $$ begin
  if (select count(*) from storage.objects where bucket_id = 'l10-files') <> 1 then raise exception 'hub_admin cannot read'; end if;
end $$;
insert into storage.objects (bucket_id, name) values ('l10-files', 'maintenance/issue9/k3j2h1x9-Admin.png');

-- 5. Nobody updates or deletes through the API (even the person who added it, even an admin).
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
do $$ declare n int; begin
  update storage.objects set name = 'leadership/issue1/k3j2h1x9-Renamed.pdf' where bucket_id = 'l10-files';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'a member updated an object'; end if;
  delete from storage.objects where bucket_id = 'l10-files';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'a member deleted an object'; end if;
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b4');
do $$ declare n int; begin
  update storage.objects set name = name || 'x' where bucket_id = 'l10-files';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'an admin updated an object'; end if;
  delete from storage.objects where bucket_id = 'l10-files';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'an admin deleted an object'; end if;
end $$;
reset role;

-- 6. Signed-out callers get nothing.
set role anon;
do $$ begin
  if (select count(*) from storage.objects where bucket_id = 'l10-files') <> 0 then raise exception 'anon can read'; end if;
end $$;
select pg_temp.expect_error($$insert into storage.objects (bucket_id, name) values ('l10-files', 'leadership/issue1/k3j2h1x9-Anon.pdf')$$, '42501');
reset role;

do $$ begin
  if (select count(*) from storage.objects where bucket_id = 'l10-files') <> 2 then raise exception 'objects must still all be there'; end if;
end $$;

select 'l10 files tests passed' as result;
