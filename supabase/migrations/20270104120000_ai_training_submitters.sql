-- Applied to the Hub's project (infkgacaecdsaidutens) on 15 Dec 2026, with the owner's yes ("yeah g o").
-- AI TRAINING: who submitted, for the Assignments trackers in Ask Sunny and Ask Bubbles (Pau, 15 Dec 2026: "make sure
-- this syncs to those who actually submitted ... and if approved make sure it also syncs here ... in all apps ... bubble
-- suny and leadership").
--
-- ADDITIVE. One read-only function, callable only by the service role. /api/ai-training/submitters calls it after the
-- shared review key (AI_TRAINING_REVIEW_KEY) matched. It returns the name each Hub submission was sent under, its review
-- status and when it was sent: never the work, an email or a user id.
create function public.ai_training_submitters(p_since date) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('userName', s.user_name, 'status', s.status, 'createdAt', s.created_at) order by s.created_at), '[]'::jsonb)
  from (
    select user_name, status, created_at from ai_training.submissions
    where created_at >= p_since::timestamptz and btrim(user_name) <> ''
    order by created_at
    limit 2000
  ) s
$$;
revoke all on function public.ai_training_submitters(date) from public, anon, authenticated;
grant execute on function public.ai_training_submitters(date) to service_role;
