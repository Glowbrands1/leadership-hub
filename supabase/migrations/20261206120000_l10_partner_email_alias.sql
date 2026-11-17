-- A Hub account can be matched from a partner app by a second email (the owner, 17 Nov 2026: "he should see it, he is the
-- owner"). Some people sign in to Ask Sunny / Ask Bubbles with a different company address than their Hub account's,
-- and the partner API finds the Hub account by email, so they got no L10 tab. Changing the Hub account's email would
-- change how they sign in to the Hub, so instead an admin records the other address here.
--
-- Only the partner lookup (l10._partner_user) reads it; Hub sign-in, roles and everything else are unchanged. The
-- rules stay: the account must be able to sign in (confirmed, not banned, not deleted), and an address that matches
-- more than one account (an alias that is also someone's own email, say) matches nobody. Rows are added with SQL by an
-- admin, like role grants; no API role can read or write the table.

create table app.user_email_aliases (
  email      text primary key check (email = lower(btrim(email)) and email <> ''),
  user_id    uuid not null references auth.users (id) on delete cascade,
  note       text,
  created_at timestamptz not null default now()
);
alter table app.user_email_aliases enable row level security;
revoke all on app.user_email_aliases from public, anon, authenticated, service_role;

create or replace function l10._partner_user(p_email text)
returns uuid
language sql stable security definer set search_path = ''
as $$
  select case when count(distinct u.id) = 1 then min(u.id::text)::uuid end
  from auth.users u
  where p_email is not null and btrim(p_email) <> ''
    and (lower(u.email) = lower(btrim(p_email))
         or u.id in (select a.user_id from app.user_email_aliases a where a.email = lower(btrim(p_email))))
    -- Only accounts that can sign in: a confirmed address, not banned, not deleted.
    and u.email_confirmed_at is not null
    and (u.banned_until is null or u.banned_until <= now())
    and u.deleted_at is null
$$;
revoke all on function l10._partner_user(text) from public, anon, authenticated, service_role;
