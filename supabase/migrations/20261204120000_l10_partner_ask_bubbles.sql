-- Ask Bubbles (Buff City Soap) opens the BCS DM L10 through the partner API, exactly as Ask Sunny opens the STC DM L10
-- (20261130120000_l10_partner_access.sql). Only the allowlist changes: partner 'ask-bubbles' may open 'bcs-dm' and
-- nothing else. Everything else is the existing partner path: Ask Bubbles signs with its own secret
-- (HUB_PARTNER_SECRET_ASK_BUBBLES), the database acts as the Hub account with the same email, checks that account's
-- meeting_bcs_dm role, and refuses every other meeting. Ask Sunny keeps stc-dm only.

insert into l10.partner_meetings (partner_id, meeting_key, note)
values ('ask-bubbles', 'bcs-dm', 'Ask Bubbles: BCS DM L10')
on conflict (partner_id, meeting_key) do nothing;

-- The BCS DM L10 has no Reference either (the owner's decision, 15 Nov 2026), exactly as the STC DM L10 since
-- 20261203120000: every read leaves the Business Plan (vto) and seats out, every save keeps the stored ones untouched,
-- nothing is deleted. Same function, one more key; src/lib/meetings/config.ts NO_REFERENCE says the same.
create or replace function l10.reference_hidden(p_meeting_key text)
returns boolean
language sql immutable set search_path = ''
as $$ select p_meeting_key in ('stc-dm', 'bcs-dm') $$;
revoke all on function l10.reference_hidden(text) from public, anon, authenticated, service_role;
