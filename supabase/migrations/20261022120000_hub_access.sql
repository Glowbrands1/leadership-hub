-- Leadership Hub access model.
--
-- Supabase Auth (auth.users) says who someone is; app.user_roles says what they may
-- see. Sign-in itself is left to the future Leadership Hub Login Center: nothing
-- here depends on how a person signs in, only on auth.uid() of their session.
-- Roles are granted by an administrator (SQL or a server-side admin tool using the
-- service role); there is no self-service path.

create schema if not exists app;
revoke all on schema app from public;
grant usage on schema app to authenticated, service_role;

create table app.roles (
  role        text primary key check (role ~ '^[a-z][a-z_]*$'),
  description text not null
);

insert into app.roles (role, description) values
  ('hub_admin',    'Administers Leadership Hub access. Implies every other role.'),
  ('salon_viewer', 'Reads Salon Details.'),
  ('salon_editor', 'Edits Salon Details. Reserved: editing is not enabled yet.');

create table app.user_roles (
  user_id    uuid        not null references auth.users (id) on delete cascade,
  role       text        not null references app.roles (role),
  granted_at timestamptz not null default now(),
  granted_by uuid        references auth.users (id) on delete set null,
  expires_at timestamptz,
  note       text,
  primary key (user_id, role)
);

alter table app.roles enable row level security;
alter table app.user_roles enable row level security;

revoke all on all tables in schema app from public, anon, authenticated;
grant select on app.roles, app.user_roles to authenticated;
grant all on app.roles, app.user_roles to service_role;

create policy "signed-in users can list roles" on app.roles
  for select to authenticated using (true);

create policy "people can see their own roles" on app.user_roles
  for select to authenticated using (user_id = (select auth.uid()));

-- True when the signed-in person holds the role (or hub_admin) and it has not expired.
-- Security definer so policies can call it without exposing other people's grants.
create function app.has_role(wanted text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from app.user_roles ur
    where ur.user_id = (select auth.uid())
      and ur.role in (wanted, 'hub_admin')
      and (ur.expires_at is null or ur.expires_at > now())
  );
$$;

revoke all on function app.has_role(text) from public, anon;
grant execute on function app.has_role(text) to authenticated, service_role;
