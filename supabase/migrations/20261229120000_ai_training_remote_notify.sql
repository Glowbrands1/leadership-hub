-- AI TRAINING: a Hub bell for work submitted in Ask Sunny and Ask Bubbles (Madeline, 7 Dec 2026: "when AI submissions
-- happen on bubbles or sunny, its not showing on my leadership hub. can you ensure these are all connected?").
--
-- ADDITIVE. One function, callable only by the service role. /api/ai-training/notify calls it after the shared review
-- key (AI_TRAINING_REVIEW_KEY) matched. The submission itself stays in the app it was made in; the Hub lists and reviews
-- it live through that app's review bridge. This only rings the bell.
--
-- The note is the same kind as a Hub submission's ('ai_training_submission', no meeting), so the bell, its link to
-- Manage training -> Submissions, the switch in notification settings and who sees it (ai_training_editor) are all
-- unchanged. Its item_id is '<app>:<the submission id there>' ('sunny:…' / 'bubbles:…'), so it can never fold into a Hub
-- submission's note. A re-send while the note is unread folds into it (count + 1), as for a Hub submission.
create function public.ai_training_notify_remote(p_app text, p_submission text, p_lesson text, p_actor text)
returns integer language plpgsql security definer set search_path = '' as $$
declare item text; lesson text := left(btrim(coalesce(p_lesson, '')), 140); who text := left(nullif(btrim(coalesce(p_actor, '')), ''), 80);
        folded integer; added integer;
begin
  if p_app is null or p_app not in ('sunny', 'bubbles') then raise exception 'unknown app' using errcode = '22023'; end if;
  if p_submission is null or p_submission !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
    raise exception 'the submission id could not be read' using errcode = '22023';
  end if;
  item := p_app || ':' || lower(p_submission);
  if lesson = '' then lesson := 'AI Training'; end if;

  update app.notifications n set count = n.count + 1, updated_at = now(), actor_name = who, excerpt = lesson
   where n.kind = 'ai_training_submission' and n.item_id = item and n.read_at is null;
  get diagnostics folded = row_count;

  insert into app.notifications (recipient, kind, meeting_key, item_id, excerpt, actor_id, actor_name)
  select distinct ur.user_id, 'ai_training_submission', null, item, lesson, null::uuid, who
  from app.user_roles ur
  join auth.users u on u.id = ur.user_id
  left join app.notification_prefs p on p.user_id = ur.user_id and p.kind = 'ai_training_submission'
  where ur.role = 'ai_training_editor' and (ur.expires_at is null or ur.expires_at > now())
    and u.deleted_at is null and (u.banned_until is null or u.banned_until <= now())
    and coalesce(p.enabled, app.notification_default('ai_training_submission'))
    and not exists (select 1 from app.notifications n where n.recipient = ur.user_id and n.kind = 'ai_training_submission'
                      and n.item_id = item and n.read_at is null);
  get diagnostics added = row_count;
  return folded + added;
end $$;
revoke all on function public.ai_training_notify_remote(text, text, text, text) from public, anon, authenticated;
grant execute on function public.ai_training_notify_remote(text, text, text, text) to service_role;
