-- BCS lease book in the database (20261211120000_bcs_lease_book.sql). Synthetic users only. Every check raises on failure.
\set ON_ERROR_STOP on

insert into app.roles (role, description) values ('meeting_leadership', 'test'), ('reporting_viewer', 'test') on conflict do nothing;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000d1', 'b-admin@example.com'),
  ('00000000-0000-0000-0000-0000000000d2', 'b-viewer@example.com'),
  ('00000000-0000-0000-0000-0000000000d3', 'b-meeting@example.com');
insert into app.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000d1', 'hub_admin'),
  ('00000000-0000-0000-0000-0000000000d2', 'salon_viewer'),
  ('00000000-0000-0000-0000-0000000000d3', 'meeting_leadership');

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

set role authenticated;

-- 1. Before any update the database has no book: readers get null, meeting-only people are refused.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d2');
do $$ begin if public.bcs_lease_book_load() is not null then raise exception 'expected no book yet'; end if; end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d3');
select pg_temp.expect_error($$select public.bcs_lease_book_load()$$, '42501');

-- 2. Proposals: admins only, known store, array of changes.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d2');
select pg_temp.expect_error($$select public.bcs_lease_book_propose('dodge', null, 'x.pdf', 's', '[]')$$, '42501');
select pg_temp.expect_error($$select public.bcs_lease_book_proposals()$$, '42501');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select pg_temp.expect_error($$select public.bcs_lease_book_propose('nowhere', null, 'x.pdf', 's', '[]')$$, '22023');
select pg_temp.expect_error($$select public.bcs_lease_book_propose('dodge', null, 'x.pdf', 's', '{}')$$, '22023');
select public.bcs_lease_book_propose('dodge', null, 'Renewal.pdf', 'Extends the term', '[{"field":"exp","proposed":"2032-03-31"}]');
do $$ begin
  if jsonb_array_length(public.bcs_lease_book_proposals()) <> 1 then raise exception 'one pending proposal expected'; end if;
end $$;

-- 3. Saving: admins only, right shape, version checked, history kept, proposal marked approved.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d2');
select pg_temp.expect_error($$select public.bcs_lease_book_save(0, '{"order":[],"stores":{},"abstracts":{}}', 'x')$$, '42501');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select pg_temp.expect_error($$select public.bcs_lease_book_save(0, '{"order":[]}', 'x')$$, '22023');
select pg_temp.expect_error($$select public.bcs_lease_book_save(3, '{"order":[],"stores":{},"abstracts":{}}', 'x')$$, 'SL409');
do $$ declare pid uuid; r jsonb; begin
  pid := (public.bcs_lease_book_proposals() -> 0 ->> 'id')::uuid;
  r := public.bcs_lease_book_save(0, '{"order":["dodge"],"stores":{"dodge":{"exp":"2032-03-31"}},"abstracts":{}}', 'Approved Renewal.pdf', pid);
  if (r ->> 'version')::int <> 1 then raise exception 'version 1 expected, got %', r; end if;
  if jsonb_array_length(public.bcs_lease_book_proposals()) <> 0 then raise exception 'proposal should be approved'; end if;
  begin
    perform public.bcs_lease_book_save(1, '{"order":[],"stores":{},"abstracts":{}}', 'again', pid);
    raise exception 'an approved proposal was approved twice';
  exception when sqlstate '22023' then null;
  end;
end $$;
select pg_temp.expect_error($$select public.bcs_lease_book_save(0, '{"order":[],"stores":{},"abstracts":{}}', 'stale')$$, 'SL409');

-- 4. Readers now get the saved book; a rejected proposal disappears.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d2');
do $$ declare r jsonb; begin
  r := public.bcs_lease_book_load();
  if (r ->> 'version')::int <> 1 or r -> 'doc' -> 'stores' -> 'dodge' ->> 'exp' <> '2032-03-31' then raise exception 'saved book not returned: %', r; end if;
end $$;
select pg_temp.expect_error($$select * from leases.book_state$$, '42501');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
do $$ declare pid uuid; begin
  pid := (public.bcs_lease_book_propose('kearney', null, 'Note.pdf', 'Nothing', '[]') ->> 'id')::uuid;
  perform public.bcs_lease_book_reject(pid);
  if jsonb_array_length(public.bcs_lease_book_proposals()) <> 0 then raise exception 'rejected proposal still pending'; end if;
end $$;
reset role;
do $$ begin
  if (select count(*) from leases.book_history) <> 1 then raise exception 'one history row expected'; end if;
end $$;

select 'bcs lease book: all checks passed';
