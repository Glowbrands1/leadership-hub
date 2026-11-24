-- BCS lease documents (20261210120000_bcs_lease_documents.sql). Synthetic users only. Every check raises on failure.
\set ON_ERROR_STOP on

-- Roles defined by other migrations (meetings, reporting); this suite only loads hub_access.
insert into app.roles (role, description) values ('meeting_leadership', 'test'), ('reporting_viewer', 'test') on conflict do nothing;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000c1', 'l-admin@example.com'),
  ('00000000-0000-0000-0000-0000000000c2', 'l-viewer@example.com'),
  ('00000000-0000-0000-0000-0000000000c3', 'l-meeting@example.com'),
  ('00000000-0000-0000-0000-0000000000c4', 'l-reporting@example.com');
insert into app.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000c1', 'hub_admin'),
  ('00000000-0000-0000-0000-0000000000c2', 'salon_viewer'),
  ('00000000-0000-0000-0000-0000000000c3', 'meeting_leadership'),
  ('00000000-0000-0000-0000-0000000000c4', 'reporting_viewer');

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

-- 1. The bucket is private, 25 MB, PDF only.
do $$ declare b record; begin
  select * into b from storage.buckets where id = 'bcs-lease-documents';
  if not found then raise exception 'bucket missing'; end if;
  if b.public then raise exception 'bucket must be private'; end if;
  if b.file_size_limit <> 26214400 then raise exception 'limit must be 25 MB'; end if;
  if b.allowed_mime_types <> array['application/pdf'] then raise exception 'PDF only, got %', b.allowed_mime_types; end if;
end $$;

-- 2. The path shape.
do $$ begin
  if not leases.path_ok('bellevue/0f8fad5b-d9cb-469f-a165-70867728950e.pdf') then raise exception 'good path refused'; end if;
  if leases.path_ok('nowhere/0f8fad5b-d9cb-469f-a165-70867728950e.pdf') then raise exception 'unknown store accepted'; end if;
  if leases.path_ok('bellevue/0f8fad5b-d9cb-469f-a165-70867728950e.exe') then raise exception 'exe accepted'; end if;
  if leases.path_ok('bellevue/../dodge/0f8fad5b-d9cb-469f-a165-70867728950e.pdf') then raise exception 'traversal accepted'; end if;
  if leases.path_ok('bellevue/Lease.pdf') then raise exception 'free name accepted'; end if;
end $$;

-- 3. Uploading: hub admins only, valid paths only.
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
insert into storage.objects (bucket_id, name, metadata) values ('bcs-lease-documents', 'bellevue/0f8fad5b-d9cb-469f-a165-70867728950e.pdf', '{"size": 1000, "mimetype": "application/pdf"}');
insert into storage.objects (bucket_id, name, metadata) values ('bcs-lease-documents', 'dodge/1f8fad5b-d9cb-469f-a165-70867728950e.pdf', '{"size": 0, "mimetype": "application/pdf"}');
select pg_temp.expect_error($$insert into storage.objects (bucket_id, name) values ('bcs-lease-documents', 'nowhere/2f8fad5b-d9cb-469f-a165-70867728950e.pdf')$$, '42501');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
select pg_temp.expect_error($$insert into storage.objects (bucket_id, name) values ('bcs-lease-documents', 'bellevue/3f8fad5b-d9cb-469f-a165-70867728950e.pdf')$$, '42501');

-- 4. Registering: admins only, with checks against the stored object.
select pg_temp.expect_error($$select public.bcs_lease_register_document('bellevue', 'bellevue/0f8fad5b-d9cb-469f-a165-70867728950e.pdf', 'Lease.pdf')$$, '42501');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select pg_temp.expect_error($$select public.bcs_lease_register_document('bellevue', 'bellevue/0f8fad5b-d9cb-469f-a165-70867728950e.pdf', 'Lease.docx')$$, '22023');
select pg_temp.expect_error($$select public.bcs_lease_register_document('dodge', 'bellevue/0f8fad5b-d9cb-469f-a165-70867728950e.pdf', 'Lease.pdf')$$, '22023');
select pg_temp.expect_error($$select public.bcs_lease_register_document('dodge', 'dodge/1f8fad5b-d9cb-469f-a165-70867728950e.pdf', 'Empty.pdf')$$, '22023');
select pg_temp.expect_error($$select public.bcs_lease_register_document('dodge', 'dodge/9f8fad5b-d9cb-469f-a165-70867728950e.pdf', 'Missing.pdf')$$, '22023');
select public.bcs_lease_register_document('bellevue', 'bellevue/0f8fad5b-d9cb-469f-a165-70867728950e.pdf', ' 2. Lease Agreement.pdf ');
select pg_temp.expect_error($$select public.bcs_lease_register_document('bellevue', 'bellevue/0f8fad5b-d9cb-469f-a165-70867728950e.pdf', 'Again.pdf')$$, '22023');

-- 5. Reading: salon and reporting viewers and admins; not meeting-only people; nobody reads the table directly.
do $$ declare r jsonb; begin
  r := public.bcs_lease_documents();
  if (r ->> 'canUpload')::boolean is not true then raise exception 'admin should be able to upload'; end if;
  if jsonb_array_length(r -> 'documents') <> 1 then raise exception 'one document expected, got %', r; end if;
  if r -> 'documents' -> 0 ->> 'name' <> '2. Lease Agreement.pdf' then raise exception 'name not trimmed: %', r; end if;
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
do $$ declare r jsonb; begin
  r := public.bcs_lease_documents();
  if (r ->> 'canUpload')::boolean then raise exception 'viewer must not upload'; end if;
  if jsonb_array_length(r -> 'documents') <> 1 then raise exception 'viewer should see the document'; end if;
  if (select count(*) from storage.objects where bucket_id = 'bcs-lease-documents') <> 2 then raise exception 'viewer should read objects'; end if;
  perform public.bcs_lease_document_path((r -> 'documents' -> 0 ->> 'id')::uuid);
end $$;
select pg_temp.expect_error($$select * from leases.bcs_documents$$, '42501');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c4');
do $$ begin
  if jsonb_array_length(public.bcs_lease_documents() -> 'documents') <> 1 then raise exception 'reporting viewer should see the document'; end if;
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c3');
select pg_temp.expect_error($$select public.bcs_lease_documents()$$, '42501');
do $$ begin
  if (select count(*) from storage.objects where bucket_id = 'bcs-lease-documents') <> 0 then raise exception 'meeting-only person read objects'; end if;
end $$;

-- 6. Removing: admins only, with the version; then it is gone from the list.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
do $$ declare id_ uuid; begin
  id_ := (public.bcs_lease_documents() -> 'documents' -> 0 ->> 'id')::uuid;
  begin
    perform public.bcs_lease_remove_document(id_, 1);
    raise exception 'viewer removed a document';
  exception when insufficient_privilege then null;
  end;
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
do $$ declare id_ uuid; begin
  id_ := (public.bcs_lease_documents() -> 'documents' -> 0 ->> 'id')::uuid;
  begin
    perform public.bcs_lease_remove_document(id_, 7);
    raise exception 'stale version accepted';
  exception when sqlstate 'SL409' then null;
  end;
  perform public.bcs_lease_remove_document(id_, 1);
  if jsonb_array_length(public.bcs_lease_documents() -> 'documents') <> 0 then raise exception 'removed document still listed'; end if;
end $$;

-- 7. Nobody updates or deletes a stored object through the API.
update storage.objects set name = 'bellevue/x.pdf' where bucket_id = 'bcs-lease-documents';
delete from storage.objects where bucket_id = 'bcs-lease-documents';
reset role;
do $$ begin
  if (select count(*) from storage.objects where bucket_id = 'bcs-lease-documents') <> 2 then raise exception 'an object was deleted'; end if;
  if exists (select 1 from storage.objects where name = 'bellevue/x.pdf') then raise exception 'an object was renamed'; end if;
end $$;

select 'bcs lease documents: all checks passed';
