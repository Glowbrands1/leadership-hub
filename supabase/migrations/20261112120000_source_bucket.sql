-- Rebuild from the Excel/CSV files: a private bucket where an administrator puts the source files for one rebuild.
-- Forward-only. The parse function reads them with the administrator's own token; nobody can change or delete an object
-- through the API (a rebuild's files stay as the record of what was imported).
--  * 'salon-sources': private, 25 MB, xlsx / csv / json.
--  * objects live at '<uuid>/<original file name>' (one folder per rebuild).
--  * storage.objects: only a Leadership Hub administrator can read or add objects there; no update or delete policy.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('salon-sources', 'salon-sources', false, 26214400,
        array['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'text/csv', 'application/vnd.ms-excel', 'application/json'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create function salon.source_path_ok(p_name text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[A-Za-z0-9 ()_.,&-]{1,120}\.(xlsx|csv|json)$';
$$;
revoke all on function salon.source_path_ok(text) from public, anon;
grant execute on function salon.source_path_ok(text) to authenticated;

create policy "salon sources: administrators read" on storage.objects for select to authenticated
  using (bucket_id = 'salon-sources' and (select app.has_role('hub_admin')));
create policy "salon sources: administrators upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'salon-sources' and (select app.has_role('hub_admin')) and salon.source_path_ok(name));
