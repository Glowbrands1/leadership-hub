-- BCS lease documents: the signed leases, amendments and letters for the seven Buff City Soap stores, uploaded from the
-- Leases page (BCS Lease Book → Lease documents) into a PRIVATE Supabase Storage bucket. Forward-only.
--
--  * Bucket 'bcs-lease-documents': private, 25 MB, PDF only. Objects live at '<store key>/<uuid>.pdf' (the person's
--    file name is kept in the table, never in the path).
--  * Who: anyone who may read Salon Details or Reporting (salon_viewer / reporting_viewer, and hub admins) may list and
--    open the documents; only hub admins (hub_admin) may upload or remove one.
--  * storage.objects policies: readers may read, admins may insert under a known store key with a path in that exact
--    shape, and NOBODY may update or delete an object through the API. A removed document is only marked removed here.
--  * The upload is done by a Server Action as the signed-in person (never a service key): the browser sends the file
--    straight to Storage with a one-time address, then public.bcs_lease_register_document records it, reading size and
--    type from the stored object itself.
--  * Two leases (Empire, Kearney) have confidentiality clauses: keep these documents internal.

create schema if not exists leases;
revoke all on schema leases from public, anon, authenticated;
grant usage on schema leases to service_role;

-- 1. The bucket ---------------------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('bcs-lease-documents', 'bcs-lease-documents', false, 26214400, array['application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- 2. The table ----------------------------------------------------------------------------------------------
create table leases.bcs_documents (
  id            uuid primary key default gen_random_uuid(),
  store_key     text not null check (store_key in ('dodge', 'grand-island', 'bellevue', 'lees-summit', 'kearney', 'empire', 'dawley')),
  storage_path  text not null unique,
  name          text not null check (length(btrim(name)) between 1 and 120),
  size_bytes    bigint not null check (size_bytes > 0 and size_bytes <= 26214400),
  uploaded_by   uuid,
  uploaded_at   timestamptz not null default now(),
  removed_by    uuid,
  removed_at    timestamptz,
  version       integer not null default 1
);
create index bcs_documents_store on leases.bcs_documents (store_key) where removed_at is null;
alter table leases.bcs_documents enable row level security;
revoke all on leases.bcs_documents from public, anon, authenticated;
grant all on leases.bcs_documents to service_role;

-- 3. Who may do what -------------------------------------------------------------------------------------------
create function leases.can_read()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select app.has_role('salon_viewer')) or (select app.has_role('reporting_viewer'));
$$;
revoke all on function leases.can_read() from public, anon;
grant execute on function leases.can_read() to authenticated;

-- Is this object name '<known store key>/<uuid>.pdf'?
create function leases.path_ok(p_name text)
returns boolean
language sql
immutable
security definer
set search_path = ''
as $$
  select p_name ~ '^(dodge|grand-island|bellevue|lees-summit|kearney|empire|dawley)/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$';
$$;
revoke all on function leases.path_ok(text) from public, anon;
grant execute on function leases.path_ok(text) to authenticated;

-- 4. Storage policies (no update or delete policy: the API refuses both) ----------------------------------------
create policy "bcs lease documents: readers read" on storage.objects for select to authenticated
  using (bucket_id = 'bcs-lease-documents' and (select leases.can_read()));
create policy "bcs lease documents: admins upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'bcs-lease-documents' and (select app.has_role('hub_admin')) and leases.path_ok(name));

-- 5. Register an uploaded document -------------------------------------------------------------------------------
create function public.bcs_lease_register_document(p_store text, p_path text, p_name text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  nm text := btrim(coalesce(p_name, ''));
  obj record;
  size_ bigint;
  res record;
begin
  if not (select app.has_role('hub_admin')) then
    raise exception 'Only hub admins can add lease documents' using errcode = '42501';
  end if;
  if nm = '' then
    raise exception 'name cannot be blank' using errcode = '22023';
  end if;
  if length(nm) > 120 then
    raise exception 'name is too long (at most 120 characters)' using errcode = '22023';
  end if;
  if nm ~ '[[:cntrl:]]' or nm ~ '[/\\]' then
    raise exception 'name cannot contain line breaks, slashes or control characters' using errcode = '22023';
  end if;
  if lower(nm) !~ '\.pdf$' then
    raise exception 'Only PDF files can be added' using errcode = '22023';
  end if;
  if p_path is null or not leases.path_ok(p_path) or split_part(p_path, '/', 1) <> p_store then
    raise exception 'The file location is not valid' using errcode = '22023';
  end if;
  select o.metadata into obj from storage.objects o where o.bucket_id = 'bcs-lease-documents' and o.name = p_path;
  if not found then
    raise exception 'The file was not received. Try again.' using errcode = '22023';
  end if;
  size_ := nullif(obj.metadata ->> 'size', '')::bigint;
  if size_ is null or size_ <= 0 then
    raise exception 'The file is empty' using errcode = '22023';
  end if;
  if size_ > 26214400 then
    raise exception 'The file is too large (at most 25 MB)' using errcode = '22023';
  end if;
  if (obj.metadata ->> 'mimetype') is distinct from 'application/pdf' then
    raise exception 'Only PDF files can be added' using errcode = '22023';
  end if;
  if exists (select 1 from leases.bcs_documents d where d.storage_path = p_path) then
    raise exception 'That file is already added' using errcode = '22023';
  end if;
  if (select count(*) from leases.bcs_documents d where d.store_key = p_store and d.removed_at is null) >= 100 then
    raise exception 'This store already has 100 documents. Remove some first.' using errcode = '22023';
  end if;
  insert into leases.bcs_documents (store_key, storage_path, name, size_bytes, uploaded_by)
  values (p_store, p_path, nm, size_, (select auth.uid()))
  returning id, version into res;
  return jsonb_build_object('id', res.id, 'version', res.version);
end;
$$;
revoke all on function public.bcs_lease_register_document(text, text, text) from public, anon;
grant execute on function public.bcs_lease_register_document(text, text, text) to authenticated;

-- 6. Remove (soft) -------------------------------------------------------------------------------------------------
create function public.bcs_lease_remove_document(p_id uuid, p_expected_version integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  res record;
begin
  if not (select app.has_role('hub_admin')) then
    raise exception 'Only hub admins can remove lease documents' using errcode = '42501';
  end if;
  update leases.bcs_documents d set removed_at = now(), removed_by = (select auth.uid()), version = d.version + 1
  where d.id = p_id and d.version = p_expected_version and d.removed_at is null
  returning d.id, d.version into res;
  if not found then
    if exists (select 1 from leases.bcs_documents where id = p_id and removed_at is not null) then
      raise exception 'That document is already removed' using errcode = '22023';
    end if;
    if exists (select 1 from leases.bcs_documents where id = p_id) then
      raise exception 'Someone else changed this. Review and retry.' using errcode = 'SL409';
    end if;
    raise exception 'That document no longer exists' using errcode = 'SL404';
  end if;
  return jsonb_build_object('id', res.id, 'version', res.version);
end;
$$;
revoke all on function public.bcs_lease_remove_document(uuid, integer) from public, anon;
grant execute on function public.bcs_lease_remove_document(uuid, integer) to authenticated;

-- 7. Read ----------------------------------------------------------------------------------------------------------
-- The documents on file for every store, plus whether this person may upload.
create function public.bcs_lease_documents()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (select leases.can_read()) then
    raise exception 'Not authorized to read lease documents' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'canUpload', (select app.has_role('hub_admin')),
    'documents', coalesce((
      select jsonb_agg(jsonb_build_object('id', d.id, 'store', d.store_key, 'name', d.name, 'size', d.size_bytes,
                                          'version', d.version, 'uploaded_at', d.uploaded_at)
             order by d.store_key, d.uploaded_at)
      from leases.bcs_documents d
      where d.removed_at is null
    ), '[]'::jsonb));
end;
$$;
revoke all on function public.bcs_lease_documents() from public, anon;
grant execute on function public.bcs_lease_documents() to authenticated;

-- The storage path of a document on file (the Server Action signs it for 5 minutes).
create function public.bcs_lease_document_path(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  d record;
begin
  if not (select leases.can_read()) then
    raise exception 'Not authorized to read lease documents' using errcode = '42501';
  end if;
  select storage_path, name into d from leases.bcs_documents where id = p_id and removed_at is null;
  if not found then
    raise exception 'That document no longer exists' using errcode = 'SL404';
  end if;
  return jsonb_build_object('path', d.storage_path, 'name', d.name);
end;
$$;
revoke all on function public.bcs_lease_document_path(uuid) from public, anon;
grant execute on function public.bcs_lease_document_path(uuid) to authenticated;
