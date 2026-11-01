# Manager accounts: role grants (draft SQL) and password reset (proposal)

Nothing here has been run or built. Accounts and grants are a separate, gated step.

## 1. Draft SQL: meeting roles for the managers (NOT applied)

Run in the Leadership Hub Supabase project (`infkgacaecdsaidutens`) by someone with the right to do it, **after** each person's
account exists (created in Authentication → Users, with the work email). Replace each `EMAIL_…` placeholder; the script refuses
to continue if an email has no account, so a typo cannot silently grant nothing.

Meeting key → role: `stc-dm` → `meeting_stc_dm`, `bcs-dm` → `meeting_bcs_dm`, `maintenance` → `meeting_maintenance`.
A person whose roles are all `meeting_*` is "meetings-only" (see `src/lib/hub-auth.ts`).

```sql
begin;

create temporary table _grants (email text, role text, note text) on commit drop;
insert into _grants (email, role, note) values
  ('EMAIL_DJ_WADE',        'meeting_stc_dm',      'DJ Wade: STC DM L10'),
  ('EMAIL_DJ_WADE',        'meeting_bcs_dm',      'DJ Wade: BCS DM L10'),
  ('EMAIL_COLENE_SCHILDT', 'meeting_stc_dm',      'Colene Schildt: STC DM L10'),
  ('EMAIL_COLENE_SCHILDT', 'meeting_bcs_dm',      'Colene Schildt: BCS DM L10'),
  ('EMAIL_SARAH_COTTON',   'meeting_stc_dm',      'Sarah Cotton: STC DM L10'),
  ('EMAIL_RACHAEL_DUGAN',  'meeting_stc_dm',      'Rachael Dugan: STC DM L10'),
  ('EMAIL_AMBER',          'meeting_bcs_dm',      'Amber: BCS DM L10'),
  ('EMAIL_CRYSTAL',        'meeting_bcs_dm',      'Crystal: BCS DM L10')
  -- when their emails are known:
  -- ,('EMAIL_JON',   'meeting_maintenance', 'Jon: Maintenance L10')
  -- ,('EMAIL_CADEN', 'meeting_maintenance', 'Caden: Maintenance L10')
;

-- Stop if any email has no account yet, or any role does not exist.
do $$
declare missing text;
begin
  select string_agg(distinct g.email, ', ') into missing
  from _grants g left join auth.users u on lower(u.email) = lower(g.email) where u.id is null;
  if missing is not null then raise exception 'no account yet for: %', missing; end if;
  select string_agg(distinct g.role, ', ') into missing
  from _grants g left join app.roles r on r.role = g.role where r.role is null;
  if missing is not null then raise exception 'unknown role: %', missing; end if;
end $$;

insert into app.user_roles (user_id, role, granted_by, expires_at, note)
select u.id, g.role,
       (select id from auth.users where lower(email) = 'paulyne.camacho@glowbrands.com'),  -- granted by
       null,                                                                                -- no expiry
       g.note
from _grants g
join auth.users u on lower(u.email) = lower(g.email)
on conflict (user_id, role) do update set expires_at = null, note = excluded.note;

-- Check before committing: every grant listed, nothing else changed.
select u.email, ur.role, ur.expires_at, ur.note
from app.user_roles ur join auth.users u on u.id = ur.user_id
where ur.role like 'meeting\_%' order by u.email, ur.role;

commit;  -- or rollback; if the check above looks wrong
```

Notes: no `hub_admin` and no `salon_*` role is granted, so these people see only `/meetings/**`, only their meetings, and
not the Leadership-only org chart or business plan. To remove access later: `delete from app.user_roles where user_id = … and role = …`
or set `expires_at`.

## 2. Proposal: password reset and first-time set-password (Supabase Auth recovery links)

Today: `src/app/login/actions.ts` only does `signInWithPassword`; accounts are invite-only and the admin sets the first password,
so a manager cannot change it. Proposal (not code yet):

**Pages and actions**
- `/login`: add "Forgot or need to set your password?" link (no design change beyond that link until Paulyne gives wishes).
- `/forgot-password`: one email field. Server Action calls `resetPasswordForEmail(email, { redirectTo: <site>/auth/confirm?next=/set-password })` and **always** answers
  "If that email has an account, we sent a link." (no account enumeration; same response and similar timing whether or not it exists).
- `/auth/confirm` (route handler): receives the link's `token_hash` + `type=recovery` (or `invite`), calls `verifyOtp`, which sets the session cookie, then redirects to `/set-password`. Uses the token-hash flow (works for server rendering, no tokens in the URL fragment).
- `/set-password` (signed-in only): new password + confirm (min 12 characters, checked server side; Supabase minimum length also raised), calls `updateUser({ password })`, then signs out other sessions and sends them to the normal landing (`/meetings` for managers). The proxy must treat `/forgot-password`, `/auth/confirm` as open pages and `/set-password` as allowed for managers (small change to `OPEN_PATHS`/`isManagerPath`, with tests).
- First-time use: the admin creates the account **without** a password and sends an "invite" (or the person uses forgot-password), so no one ever has to relay a password.

**Supabase Auth settings that must change (dashboard, Authentication)**
- URL Configuration: Site URL = the production hub URL; Redirect URLs allow-list = `<production>/auth/confirm` (and the beta URL if used). Anything else is refused by Supabase.
- Email templates: Reset Password (and Invite) templates changed to link to `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery` (or `invite`), plain wording, company name.
- SMTP: Supabase's built-in mailer is for testing only and is heavily rate limited (a few emails per hour) and may land in spam. Real use needs custom SMTP (provider + SPF/DKIM on the sending domain), then raise the email rate limit accordingly.
- Settings to check: "Secure password change" (require recent sign-in) and minimum password length; OTP/recovery link expiry (default 1 hour; 30 minutes is plenty, set in Auth → Email).

**Security notes**
- Rate limits: Supabase limits recovery emails per address/IP; add an app-level limit per IP on `/forgot-password` too.
- No enumeration: identical message and status for known and unknown emails; never reveal "no such user".
- Tokens: single-use, expiring (set to ≤30 min); the link is verified server side and immediately replaced by a session cookie; the page after it must not keep the token in the URL.
- After a reset: invalidate other sessions; keep role checks unchanged (a reset grants no new role).
- Log reset requests (without emails in plain text where avoidable).

**Fit with the login redesign:** the forgot/set-password pages reuse whatever the login page becomes (same card, fields, buttons).
Build them after the design wishes arrive, so they are designed once. Size: about 1.5 days including tests and a hosted check; blocked on SMTP choice.
