-- Phase 3: documents. Files (lease documents, scans, photos) uploaded to a PRIVATE Supabase Storage bucket, one
-- row per file in salon.lease_files, with history and restore. Forward-only.
--
--  * Bucket 'salon-documents': private, 25 MB, pdf / docx / xlsx / png / jpg only. Objects live at
--    '<salon code>/<uuid>.<ext>' (the person's file name is kept in the table, never in the path).
--  * storage.objects policies: viewers may read, editors may insert under an existing salon code with a path in
--    that exact shape, and NOBODY may update or delete an object through the API. A removed file is only marked
--    removed here; its object stays in the bucket so it can be restored.
--  * The upload is done by a Server Action as the signed-in person (never a service key), which then calls
--    public.salon_register_file. The function reads size and type from the stored object itself, not from the
--    caller, and refuses anything that does not fit.
--  * Remove / restore are audited updates (History shows who uploaded, removed and restored which file).
--  * salon.lease_files has no foreign key and is not touched by the baseline loader (like settings): reloading
--    Marissa's baseline never deletes an uploaded file.

-- 1. The bucket ---------------------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('salon-documents', 'salon-documents', false, 26214400,
        array['application/pdf',
              'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
              'image/png', 'image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- 2. The table ----------------------------------------------------------------------------------------------
create table salon.lease_files (
  id             uuid primary key default gen_random_uuid(),
  salon_code     text not null,
  sort           integer not null,
  storage_path   text not null unique,
  name           text not null check (length(btrim(name)) between 1 and 120),
  size_bytes     bigint not null check (size_bytes > 0 and size_bytes <= 26214400),
  mime           text not null,
  uploaded_by    uuid,
  uploaded_at    timestamptz not null default now(),
  removed_by     uuid,
  removed_at     timestamptz,
  version        integer not null default 1,
  origin         text not null default 'manual' check (origin in ('import', 'manual')),
  source_snapshot jsonb,
  updated_by     uuid,
  updated_at     timestamptz,
  unique (salon_code, sort)
);

create trigger stamp_snapshot before insert on salon.lease_files for each row execute function salon.stamp_snapshot();
create trigger audit after insert or update or delete on salon.lease_files for each row execute function salon.audit();
alter table salon.lease_files enable row level security;
revoke all on salon.lease_files from public, anon, authenticated;
grant select on salon.lease_files to authenticated;
grant all on salon.lease_files to service_role;
create policy "salon viewers can read" on salon.lease_files for select to authenticated using ((select app.has_role('salon_viewer')));

-- 3. Storage policies ---------------------------------------------------------------------------------------
-- Is this object name '<existing salon code>/<uuid>.<allowed extension>'?
create function salon.file_path_ok(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_name ~ '^[A-Za-z0-9-]{1,20}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|docx|xlsx|png|jpg)$'
     and exists (select 1 from salon.salons s where s.code = split_part(p_name, '/', 1));
$$;
revoke all on function salon.file_path_ok(text) from public, anon;
grant execute on function salon.file_path_ok(text) to authenticated;

create policy "salon documents: viewers read" on storage.objects for select to authenticated
  using (bucket_id = 'salon-documents' and (select app.has_role('salon_viewer')));
create policy "salon documents: editors upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'salon-documents' and (select app.has_role('salon_editor')) and salon.file_path_ok(name));

-- 4. Register an uploaded file ------------------------------------------------------------------------------
create function public.salon_register_file(p_code text, p_path text, p_name text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  nm text := btrim(coalesce(p_name, ''));
  ext text;
  obj record;
  size_ bigint;
  mime_ text;
  want_mime text;
  res record;
begin
  if not (select app.has_role('salon_editor')) then
    raise exception 'Not authorized to edit Salon Details' using errcode = '42501';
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
  ext := lower(substring(nm from '\.([A-Za-z0-9]+)$'));
  if ext is null or ext <> all (array['pdf', 'docx', 'xlsx', 'png', 'jpg', 'jpeg']) then
    raise exception 'Only PDF, Word (docx), Excel (xlsx), PNG and JPG files can be added' using errcode = '22023';
  end if;
  if p_path is null or not salon.file_path_ok(p_path) or split_part(p_path, '/', 1) <> p_code then
    raise exception 'The file location is not valid' using errcode = '22023';
  end if;
  if substring(p_path from '\.([a-z]+)$') is distinct from (case when ext = 'jpeg' then 'jpg' else ext end) then
    raise exception 'The file type does not match its name' using errcode = '22023';
  end if;
  if not exists (select 1 from salon.salons where code = p_code) then
    raise exception 'That salon no longer exists' using errcode = 'SL404';
  end if;
  perform pg_advisory_xact_lock(hashtext('salon_rows:lease_files:' || p_code));
  select o.name, o.metadata into obj from storage.objects o where o.bucket_id = 'salon-documents' and o.name = p_path;
  if not found then
    raise exception 'The file was not received. Try again.' using errcode = '22023';
  end if;
  size_ := nullif(obj.metadata ->> 'size', '')::bigint;
  mime_ := obj.metadata ->> 'mimetype';
  if size_ is null or size_ <= 0 then
    raise exception 'The file is empty' using errcode = '22023';
  end if;
  if size_ > 26214400 then
    raise exception 'The file is too large (at most 25 MB)' using errcode = '22023';
  end if;
  want_mime := case right(p_path, 4)
    when '.pdf' then 'application/pdf'
    when 'docx' then 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    when 'xlsx' then 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    when '.png' then 'image/png'
    else 'image/jpeg' end;
  if mime_ is distinct from want_mime then
    raise exception 'The file type does not match its name' using errcode = '22023';
  end if;
  if exists (select 1 from salon.lease_files f where f.storage_path = p_path) then
    raise exception 'That file is already added' using errcode = '22023';
  end if;
  if (select count(*) from salon.lease_files f where f.salon_code = p_code and f.removed_at is null) >= 100 then
    raise exception 'This salon already has 100 files. Remove some first.' using errcode = '22023';
  end if;
  insert into salon.lease_files (salon_code, sort, storage_path, name, size_bytes, mime, uploaded_by, origin, updated_by, updated_at)
  values (p_code, salon._next_sort('lease_files', p_code), p_path, nm, size_, mime_, (select auth.uid()), 'manual', (select auth.uid()), now())
  returning id, version, updated_at into res;
  return jsonb_build_object('id', res.id, 'version', res.version, 'updated_at', res.updated_at);
end;
$$;
revoke all on function public.salon_register_file(text, text, text) from public, anon;
grant execute on function public.salon_register_file(text, text, text) to authenticated;

-- 5. Remove (soft) and restore ------------------------------------------------------------------------------
create function public.salon_remove_file(p_id uuid, p_expected_version integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  res record;
begin
  if not (select app.has_role('salon_editor')) then
    raise exception 'Not authorized to edit Salon Details' using errcode = '42501';
  end if;
  update salon.lease_files f set removed_at = now(), removed_by = (select auth.uid()), version = f.version + 1, origin = 'manual',
         updated_by = (select auth.uid()), updated_at = now()
  where f.id = p_id and f.version = p_expected_version and f.removed_at is null
  returning f.id, f.version, f.updated_at into res;
  if not found then
    if exists (select 1 from salon.lease_files where id = p_id and removed_at is not null) then
      raise exception 'That file is already removed' using errcode = '22023';
    end if;
    if exists (select 1 from salon.lease_files where id = p_id) then
      raise exception 'Someone else changed this. Review and retry.' using errcode = 'SL409';
    end if;
    raise exception 'That file no longer exists' using errcode = 'SL404';
  end if;
  return jsonb_build_object('id', res.id, 'version', res.version, 'updated_at', res.updated_at);
end;
$$;
revoke all on function public.salon_remove_file(uuid, integer) from public, anon;
grant execute on function public.salon_remove_file(uuid, integer) to authenticated;

create function public.salon_restore_file(p_id uuid, p_expected_version integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  res record;
  sc text;
begin
  if not (select app.has_role('salon_editor')) then
    raise exception 'Not authorized to edit Salon Details' using errcode = '42501';
  end if;
  select salon_code into sc from salon.lease_files where id = p_id;
  if sc is not null then
    perform pg_advisory_xact_lock(hashtext('salon_rows:lease_files:' || sc));
    if (select count(*) from salon.lease_files f where f.salon_code = sc and f.removed_at is null) >= 100
       and exists (select 1 from salon.lease_files where id = p_id and removed_at is not null) then
      raise exception 'This salon already has 100 files. Remove some first.' using errcode = '22023';
    end if;
  end if;
  perform salon.mark_change('restore', null);
  update salon.lease_files f set removed_at = null, removed_by = null, version = f.version + 1, origin = 'manual',
         updated_by = (select auth.uid()), updated_at = now()
  where f.id = p_id and f.version = p_expected_version and f.removed_at is not null
  returning f.id, f.version, f.updated_at into res;
  if not found then
    if exists (select 1 from salon.lease_files where id = p_id and removed_at is null) then
      raise exception 'That file is already back' using errcode = '22023';
    end if;
    if exists (select 1 from salon.lease_files where id = p_id) then
      raise exception 'Someone else changed this. Review and retry.' using errcode = 'SL409';
    end if;
    raise exception 'That file no longer exists' using errcode = 'SL404';
  end if;
  perform set_config('salon.change', '', true);
  return jsonb_build_object('id', res.id, 'version', res.version, 'updated_at', res.updated_at);
end;
$$;
revoke all on function public.salon_restore_file(uuid, integer) from public, anon;
grant execute on function public.salon_restore_file(uuid, integer) to authenticated;

-- 6. Lists --------------------------------------------------------------------------------------------------
-- Viewers see the files that are on file; editors (who also see who) may ask for the removed ones.
create function public.salon_files(p_code text, p_removed boolean default false)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  editor boolean := (select app.has_role('salon_editor'));
begin
  if not (select app.has_role('salon_viewer')) then
    raise exception 'Not authorized to read Salon files' using errcode = '42501';
  end if;
  if p_removed and not editor then
    raise exception 'Not authorized to read removed files' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', f.id, 'name', f.name, 'size', f.size_bytes, 'mime', f.mime, 'version', f.version,
             'uploaded_at', f.uploaded_at, 'uploaded_by', case when editor then f.uploaded_by end,
             'removed_at', f.removed_at, 'removed_by', case when editor then f.removed_by end)
           order by f.sort)
    from salon.lease_files f
    where f.salon_code = p_code and (f.removed_at is not null) = coalesce(p_removed, false)
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.salon_files(text, boolean) from public, anon;
grant execute on function public.salon_files(text, boolean) to authenticated;

-- The storage path of a file that is on file (the Server Action signs it for 5 minutes).
create function public.salon_file_path(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  f record;
begin
  if not (select app.has_role('salon_viewer')) then
    raise exception 'Not authorized to read Salon files' using errcode = '42501';
  end if;
  select storage_path, name into f from salon.lease_files where id = p_id and removed_at is null;
  if not found then
    raise exception 'That file no longer exists' using errcode = 'SL404';
  end if;
  return jsonb_build_object('path', f.storage_path, 'name', f.name);
end;
$$;
revoke all on function public.salon_file_path(uuid) from public, anon;
grant execute on function public.salon_file_path(uuid) to authenticated;

-- Who uploaded, removed and restored which file at a salon (editors).
create function public.salon_file_history(p_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not ((select app.has_role('salon_editor')) and (select app.has_role('salon_viewer'))) then
    raise exception 'Not authorized to read Salon history' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', e.id, 'at', e.at, 'by', e.user_id, 'action', e.what, 'name', e.name, 'file', e.row_id) order by e.id desc)
    from (
      select a.id, a.at, a.user_id, a.row_id, a.after ->> 'name' as name,
             case when a.action = 'insert' then 'uploaded'
                  when a.after ->> 'removed_at' is not null and a.before ->> 'removed_at' is null then 'removed'
                  when a.after ->> 'removed_at' is null and a.before ->> 'removed_at' is not null then 'restored'
                  else 'changed' end as what
      from app.audit_log a
      where a.table_name = 'lease_files' and a.action in ('insert', 'update') and a.after ->> 'salon_code' = p_code
      order by a.id desc limit 200
    ) e
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.salon_file_history(text) from public, anon;
grant execute on function public.salon_file_history(text) to authenticated;
