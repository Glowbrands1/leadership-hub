-- AI TRAINING: attach files to a submission (Pau, 7 Dec 2026: "build it, ability to attach file or link should be ok for
-- all 3 application"). A manager wrote on 7 Dec: "I can see the option to submit, but I cannot attach a document." Until
-- now a submission took a written response and/or a link, nothing else.
--
-- ADDITIVE. One new PRIVATE bucket, its storage policies, one new column (files, '[]' for every existing submission), and
-- the submit / edit functions take the files. The old four-argument functions keep working (no files added; an edit keeps
-- the files already there), so the app deployed before this migration and the one after both work.
--
--  * Bucket 'ai-training-files': private, 25 MB, PDF / Word / Excel / PowerPoint / PNG / JPG (the L10 files' list).
--  * Objects live at '<the author's user id>/<random>-<file name>'. A person may add objects only in their own folder, and
--    only while they can open AI Training (any active Hub role).
--  * Reading: the author (their own folder) and AI Training reviewers (ai_training_editor; hub_admin implies it).
--  * NOBODY updates or deletes an object through the API. Removing a file from a submission only unlists it.
--  * A submission lists at most 5 files {name, path, size}. Submit and edit re-check every path: inside the author's own
--    folder, in this bucket, and really stored (the size comes from Storage, not from the browser).
--  * A response needs at least one of: written text, a link, a file.

-- 1. The bucket ---------------------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ai-training-files', 'ai-training-files', false, 26214400,
        array['application/pdf',
              'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
              'application/vnd.openxmlformats-officedocument.presentationml.presentation',
              'image/png', 'image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- 2. Path rules (in app: the storage policies run as the signed-in person, who has no access to schema ai_training) ----
-- '<user id>/<random>-<name>.<allowed extension>'; no segment can hold a slash, so a path cannot leave its folder.
create function app.ai_training_file_path_ok(p_name text, p_owner uuid)
returns boolean language sql immutable set search_path = '' as $$
  select p_owner is not null and p_name is not null and length(p_name) <= 300 and p_name !~ '\.\.'
     and p_name ~ ('^' || p_owner::text || '/[A-Za-z0-9]{6,40}-[A-Za-z0-9_.-]{1,120}\.(pdf|docx|xlsx|pptx|png|jpg)$')
$$;
revoke all on function app.ai_training_file_path_ok(text, uuid) from public, anon;
grant execute on function app.ai_training_file_path_ok(text, uuid) to authenticated, service_role;

-- May the signed-in person add this object? Their own folder, and they can open AI Training (any active Hub role).
create function app.ai_training_file_can_add(p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.ai_training_file_path_ok(p_name, (select auth.uid()))
     and exists (select 1 from app.user_roles ur
                 where ur.user_id = (select auth.uid()) and (ur.expires_at is null or ur.expires_at > now()))
$$;
revoke all on function app.ai_training_file_can_add(text) from public, anon;
grant execute on function app.ai_training_file_can_add(text) to authenticated;

-- 3. Storage policies ---------------------------------------------------------------------------------------
-- No update and no delete policy exists, so the API refuses both (RLS default deny).
create policy "ai training files: author or reviewer reads" on storage.objects for select to authenticated
  using (bucket_id = 'ai-training-files'
         and (split_part(name, '/', 1) = (select auth.uid())::text or (select app.has_role('ai_training_editor'))));
create policy "ai training files: author uploads" on storage.objects for insert to authenticated
  with check (bucket_id = 'ai-training-files' and (select app.ai_training_file_can_add(name)));

-- 4. The files on a submission ------------------------------------------------------------------------------
alter table ai_training.submissions add column files jsonb not null default '[]'::jsonb
  check (jsonb_typeof(files) = 'array' and jsonb_array_length(files) <= 5);

-- The files a submission may list, cleaned: each {name, path, size}, the path in p_owner's folder of this bucket and
-- really stored, no path twice, at most 5. Raises 22023 with words a person can read.
create function ai_training.clean_files(p_files jsonb, p_owner uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare f jsonb; out jsonb := '[]'::jsonb; nm text; p text; sz bigint;
begin
  if p_files is null or p_files = 'null'::jsonb then return out; end if;
  if jsonb_typeof(p_files) <> 'array' then raise exception 'the attached files could not be read' using errcode = '22023'; end if;
  if jsonb_array_length(p_files) > 5 then raise exception 'attach 5 files at most' using errcode = '22023'; end if;
  for f in select * from jsonb_array_elements(p_files) loop
    p := case when jsonb_typeof(f) = 'object' then f ->> 'path' end;
    nm := btrim(coalesce(case when jsonb_typeof(f) = 'object' then f ->> 'name' end, ''));
    if not app.ai_training_file_path_ok(p, p_owner) then raise exception 'an attached file could not be found; attach it again' using errcode = '22023'; end if;
    if nm = '' or length(nm) > 200 or nm ~ '[\x00-\x1f\x7f/\\]' then raise exception 'an attached file has a name that cannot be used' using errcode = '22023'; end if;
    if out @> jsonb_build_array(jsonb_build_object('path', p)) then continue; end if;
    select coalesce((o.metadata ->> 'size')::bigint, 0) into sz from storage.objects o where o.bucket_id = 'ai-training-files' and o.name = p;
    if not found then raise exception 'an attached file did not finish uploading; attach it again' using errcode = '22023'; end if;
    out := out || jsonb_build_array(jsonb_build_object('name', nm, 'path', p, 'size', sz));
  end loop;
  return out;
end $$;
revoke all on function ai_training.clean_files(jsonb, uuid) from public, anon, authenticated;

create function ai_training.check_response(p_body text, p_link text, p_files jsonb) returns void language plpgsql immutable set search_path = '' as $$
begin
  if length(coalesce(p_body, '')) > 20000 then raise exception 'your response is too long (20,000 characters at most)' using errcode = '22023'; end if;
  if p_link is not null and (p_link !~ '^https?://\S+$' or length(p_link) > 2000) then raise exception 'the link must start with http:// or https://' using errcode = '22023'; end if;
  if btrim(coalesce(p_body, '')) = '' and p_link is null and jsonb_array_length(coalesce(p_files, '[]'::jsonb)) = 0 then
    raise exception 'write a response, add a link or attach a file' using errcode = '22023';
  end if;
end $$;
revoke all on function ai_training.check_response(text, text, jsonb) from public, anon, authenticated;

-- The JSON a submission is read as: as before, plus its files.
create or replace function ai_training.submission_json(s ai_training.submissions) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', s.id, 'lesson_id', s.lesson_id, 'user_name', s.user_name, 'title', s.title, 'body', s.body,
    'link_url', s.link_url, 'files', s.files, 'status', s.status, 'feedback', s.feedback, 'reviewed_by_name', s.reviewed_by_name,
    'reviewed_at', s.reviewed_at, 'created_at', s.created_at,
    'lesson_title', l.title, 'track_slug', t.slug, 'lesson_slug', l.slug)
  from (select 1) one
  left join ai_training.lessons l on l.id = s.lesson_id
  left join ai_training.tracks t on t.id = l.track_id
$$;

-- 5. Submit and edit, with files ----------------------------------------------------------------------------
create function public.ai_training_submit(p_lesson_id uuid, p_title text, p_body text, p_link_url text, p_files jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare l ai_training.lessons; me uuid := (select auth.uid()); new_id uuid; link text := nullif(btrim(coalesce(p_link_url, '')), ''); fs jsonb;
begin
  perform ai_training.require_read();
  select * into l from ai_training.lessons where id = p_lesson_id;
  if not found or (not ai_training.can_edit() and not ai_training.lesson_is_public(l.status, l.module_id)) then
    raise exception 'that lesson is not available' using errcode = 'P0002';
  end if;
  fs := ai_training.clean_files(p_files, me);
  perform ai_training.check_response(p_body, link, fs);
  if length(btrim(coalesce(p_title, ''))) > 300 then raise exception 'the title is too long' using errcode = '22023'; end if;
  insert into ai_training.submissions (lesson_id, user_id, user_name, user_email, title, body, link_url, files)
  values (l.id, me, ai_training.name_of(me), coalesce((select email from auth.users where id = me), ''),
          coalesce(nullif(btrim(coalesce(p_title, '')), ''), l.title), btrim(coalesce(p_body, '')), link, fs)
  returning id into new_id;
  return new_id;
end $$;

-- The author edits their own submission (not once approved); that sends it back to review. False when not theirs or approved.
create function public.ai_training_edit_submission(p_id uuid, p_title text, p_body text, p_link_url text, p_files jsonb) returns boolean language plpgsql security definer set search_path = '' as $$
declare link text := nullif(btrim(coalesce(p_link_url, '')), ''); fs jsonb;
begin
  perform ai_training.require_read();
  fs := ai_training.clean_files(p_files, (select auth.uid()));
  perform ai_training.check_response(p_body, link, fs);
  if length(btrim(coalesce(p_title, ''))) not between 1 and 300 then raise exception 'the title is required (300 characters at most)' using errcode = '22023'; end if;
  update ai_training.submissions set title = btrim(p_title), body = btrim(coalesce(p_body, '')), link_url = link, files = fs, status = 'pending'
   where id = p_id and user_id = (select auth.uid()) and status <> 'approved';
  return found;
end $$;

-- The four-argument versions (the app deployed before this migration): submit adds no files; edit keeps the files there.
create or replace function public.ai_training_submit(p_lesson_id uuid, p_title text, p_body text, p_link_url text) returns uuid language sql security definer set search_path = '' as $$
  select public.ai_training_submit(p_lesson_id, p_title, p_body, p_link_url, '[]'::jsonb)
$$;
create or replace function public.ai_training_edit_submission(p_id uuid, p_title text, p_body text, p_link_url text) returns boolean language sql security definer set search_path = '' as $$
  select public.ai_training_edit_submission(p_id, p_title, p_body, p_link_url,
    coalesce((select s.files from ai_training.submissions s where s.id = p_id and s.user_id = (select auth.uid())), '[]'::jsonb))
$$;

revoke all on function public.ai_training_submit(uuid, text, text, text, jsonb), public.ai_training_edit_submission(uuid, text, text, text, jsonb) from public, anon;
grant execute on function public.ai_training_submit(uuid, text, text, text, jsonb), public.ai_training_edit_submission(uuid, text, text, text, jsonb) to authenticated;
