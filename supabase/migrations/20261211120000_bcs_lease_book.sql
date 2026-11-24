-- BCS Lease Book in the database, kept in sync with the signed documents. Forward-only.
--
--  * leases.book_state: the whole lease book (the JSON the Leases page reads) as ONE versioned document. While it has no
--    row, the page uses the copy built into the app (src/lib/data/lease-book.json); the first approved update saves the
--    full book here and from then on the database copy is the one shown.
--  * leases.book_history: every saved version, append-only (who, when, why), so a change can be looked up or put back.
--  * leases.book_proposals: changes read from an uploaded document (by Claude, on the server, as the admin who uploaded
--    it), waiting for a hub admin to approve or reject. Nothing reaches the page until an admin approves.
--  * Who: readers of lease documents (salon/reporting viewers, hub admins) load the book; only hub admins propose,
--    approve, reject and save. All tables are closed to the API roles; everything goes through these functions.
--  Needs 20261210120000_bcs_lease_documents.

create table leases.book_state (
  id          integer primary key check (id = 1),
  doc         jsonb not null,
  version     integer not null check (version >= 1),
  updated_at  timestamptz not null default now(),
  updated_by  uuid
);

create table leases.book_history (
  id        bigint generated always as identity primary key,
  version   integer not null,
  doc       jsonb not null,
  note      text not null default '',
  saved_at  timestamptz not null default now(),
  saved_by  uuid,
  proposal  uuid
);

create table leases.book_proposals (
  id          uuid primary key default gen_random_uuid(),
  store_key   text not null check (store_key in ('dodge', 'grand-island', 'bellevue', 'lees-summit', 'kearney', 'empire', 'dawley')),
  document_id uuid references leases.bcs_documents (id),
  document    text not null default '',
  summary     text not null default '',
  changes     jsonb not null check (jsonb_typeof(changes) = 'array'),
  status      text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at  timestamptz not null default now(),
  created_by  uuid,
  decided_at  timestamptz,
  decided_by  uuid
);

alter table leases.book_state enable row level security;
alter table leases.book_history enable row level security;
alter table leases.book_proposals enable row level security;
revoke all on leases.book_state, leases.book_history, leases.book_proposals from public, anon, authenticated;
grant all on leases.book_state, leases.book_history, leases.book_proposals to service_role;

-- Load the book (null while the app's built-in copy is still the current one).
create function public.bcs_lease_book_load()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s record;
begin
  if not (select leases.can_read()) then
    raise exception 'Not authorized to read the lease book' using errcode = '42501';
  end if;
  select doc, version, updated_at into s from leases.book_state where id = 1;
  if not found then
    return null;
  end if;
  return jsonb_build_object('doc', s.doc, 'version', s.version, 'updated_at', s.updated_at);
end;
$$;
revoke all on function public.bcs_lease_book_load() from public, anon;
grant execute on function public.bcs_lease_book_load() to authenticated;

-- Save a new version. p_expected_version is the version the change was made from (0 = the app's built-in copy).
-- With p_proposal, that pending proposal is marked approved in the same transaction.
create function public.bcs_lease_book_save(p_expected_version integer, p_doc jsonb, p_note text, p_proposal uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  cur integer;
  nxt integer;
begin
  if not (select app.has_role('hub_admin')) then
    raise exception 'Only hub admins can update the lease book' using errcode = '42501';
  end if;
  if p_doc is null or jsonb_typeof(p_doc) is distinct from 'object' or jsonb_typeof(p_doc -> 'stores') is distinct from 'object'
     or jsonb_typeof(p_doc -> 'order') is distinct from 'array' or jsonb_typeof(p_doc -> 'abstracts') is distinct from 'object' then
    raise exception 'The lease book is not in the expected shape' using errcode = '22023';
  end if;
  if octet_length(p_doc::text) > 2000000 then
    raise exception 'The lease book is too large' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('leases:book_state'));
  select version into cur from leases.book_state where id = 1;
  if coalesce(cur, 0) <> p_expected_version then
    raise exception 'Someone else changed the lease book. Review and retry.' using errcode = 'SL409';
  end if;
  if p_proposal is not null and not exists (select 1 from leases.book_proposals where id = p_proposal and status = 'pending') then
    raise exception 'That update was already approved or rejected' using errcode = '22023';
  end if;
  nxt := coalesce(cur, 0) + 1;
  insert into leases.book_state (id, doc, version, updated_at, updated_by)
  values (1, p_doc, nxt, now(), (select auth.uid()))
  on conflict (id) do update set doc = excluded.doc, version = excluded.version, updated_at = excluded.updated_at, updated_by = excluded.updated_by;
  insert into leases.book_history (version, doc, note, saved_by, proposal)
  values (nxt, p_doc, left(coalesce(p_note, ''), 500), (select auth.uid()), p_proposal);
  if p_proposal is not null then
    update leases.book_proposals set status = 'approved', decided_at = now(), decided_by = (select auth.uid()) where id = p_proposal;
  end if;
  return jsonb_build_object('version', nxt);
end;
$$;
revoke all on function public.bcs_lease_book_save(integer, jsonb, text, uuid) from public, anon;
grant execute on function public.bcs_lease_book_save(integer, jsonb, text, uuid) to authenticated;

-- Record the changes read from a document, for review.
create function public.bcs_lease_book_propose(p_store text, p_document uuid, p_document_name text, p_summary text, p_changes jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_id uuid;
begin
  if not (select app.has_role('hub_admin')) then
    raise exception 'Only hub admins can propose lease book updates' using errcode = '42501';
  end if;
  if p_store not in ('dodge', 'grand-island', 'bellevue', 'lees-summit', 'kearney', 'empire', 'dawley') then
    raise exception 'Unknown store' using errcode = '22023';
  end if;
  if p_changes is null or jsonb_typeof(p_changes) is distinct from 'array' or jsonb_array_length(p_changes) > 40 or octet_length(p_changes::text) > 100000 then
    raise exception 'The proposed changes are not in the expected shape' using errcode = '22023';
  end if;
  if p_document is not null and not exists (select 1 from leases.bcs_documents where id = p_document and store_key = p_store) then
    raise exception 'That document is not on file for this store' using errcode = '22023';
  end if;
  -- One open proposal per document: a re-check replaces the earlier pending one.
  if p_document is not null then
    update leases.book_proposals set status = 'rejected', decided_at = now(), decided_by = (select auth.uid())
    where document_id = p_document and status = 'pending';
  end if;
  insert into leases.book_proposals (store_key, document_id, document, summary, changes, created_by)
  values (p_store, p_document, left(coalesce(p_document_name, ''), 200), left(coalesce(p_summary, ''), 2000), p_changes, (select auth.uid()))
  returning id into new_id;
  return jsonb_build_object('id', new_id);
end;
$$;
revoke all on function public.bcs_lease_book_propose(text, uuid, text, text, jsonb) from public, anon;
grant execute on function public.bcs_lease_book_propose(text, uuid, text, text, jsonb) to authenticated;

-- Pending proposals (hub admins).
create function public.bcs_lease_book_proposals()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (select app.has_role('hub_admin')) then
    raise exception 'Only hub admins can review lease book updates' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', p.id, 'store', p.store_key, 'documentId', p.document_id, 'document', p.document,
                                        'summary', p.summary, 'changes', p.changes, 'created_at', p.created_at)
           order by p.created_at)
    from leases.book_proposals p
    where p.status = 'pending'
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.bcs_lease_book_proposals() from public, anon;
grant execute on function public.bcs_lease_book_proposals() to authenticated;

create function public.bcs_lease_book_reject(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (select app.has_role('hub_admin')) then
    raise exception 'Only hub admins can review lease book updates' using errcode = '42501';
  end if;
  update leases.book_proposals set status = 'rejected', decided_at = now(), decided_by = (select auth.uid())
  where id = p_id and status = 'pending';
  if not found then
    raise exception 'That update was already approved or rejected' using errcode = '22023';
  end if;
  return jsonb_build_object('id', p_id);
end;
$$;
revoke all on function public.bcs_lease_book_reject(uuid) from public, anon;
grant execute on function public.bcs_lease_book_reject(uuid) to authenticated;
