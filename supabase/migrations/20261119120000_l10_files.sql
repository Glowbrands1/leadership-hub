-- DRAFT (not applied). L10 files: documents, screenshots and spreadsheets attached to IDS issues (Lovable row 36).
-- Forward-only and additive: one new PRIVATE bucket and storage policies. No table: the list of files on an issue stays
-- in the meeting document (issues[].files = {name, path, size, uploadedBy}), exactly as Lovable and the hub keep it.
--
--  * Bucket 'l10-files': private, 25 MB, pdf / docx / xlsx / png / jpg only (Lovable's was 'ids-files', open to any type).
--  * Objects live at '<meeting key>/<issue id>/<random>-<file name>'. The meeting key must be a real meeting.
--  * A person may read and add objects only for a meeting whose role they hold: app.has_role(l10.role_for(key)).
--    hub_admin implies every role (app.has_role already says so).
--  * NOBODY updates or deletes an object through the API (Lovable let any member delete). Removing a file on an issue
--    only unlists it from the meeting document; the object stays in the bucket.
--  * The Server Action uploads as the signed-in person (a one-time signed upload address; never a service key), checks the
--    first bytes of the stored file, and signs a link for 1 hour only after the same role check (Storage applies the
--    select policy below to the signer).

-- 1. The bucket ---------------------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('l10-files', 'l10-files', false, 26214400,
        array['application/pdf',
              'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
              'application/vnd.openxmlformats-officedocument.presentationml.presentation',
              'image/png', 'image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- 2. Is this object name '<existing meeting key>/<issue id>/<random>-<name>.<allowed extension>'? --------------
-- The issue id and the random part are letters, digits, '_' and '-' only; the name part also allows '.'. No segment can
-- hold a slash, so a path cannot climb out of its meeting's folder.
create function l10.file_path_ok(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_name ~ '^[a-z0-9-]{1,40}/[A-Za-z0-9_-]{1,64}/[A-Za-z0-9]{6,40}-[A-Za-z0-9_.-]{1,120}\.(pdf|docx|xlsx|pptx|png|jpg)$'
     and length(p_name) <= 300
     and p_name !~ '\.\.'
     and exists (select 1 from l10.meetings m where m.key = split_part(p_name, '/', 1));
$$;
revoke all on function l10.file_path_ok(text) from public, anon;
grant execute on function l10.file_path_ok(text) to authenticated;

-- 3. Storage policies ---------------------------------------------------------------------------------------
-- No update and no delete policy exists, so the API refuses both (RLS default deny).
create policy "l10 files: members read" on storage.objects for select to authenticated
  using (bucket_id = 'l10-files' and (select app.has_role(l10.role_for(split_part(name, '/', 1)))));
create policy "l10 files: members upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'l10-files' and (select app.has_role(l10.role_for(split_part(name, '/', 1)))) and l10.file_path_ok(name));
