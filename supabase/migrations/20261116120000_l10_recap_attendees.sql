-- Recaps keep who attended and how each person rated the meeting, as the Lovable app did
-- (for example [{"name":"...","rating":9}]). Schema only; no data.
alter table l10.meeting_recaps add column attendees jsonb not null default '[]'::jsonb;
