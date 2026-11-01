-- DRAFT (not applied): who may open the company org chart.
--
-- Lovable limited the org chart to Curt, Marissa and Maddie with a name list in the
-- browser, so anyone could still reach it. This moves that rule into the database.
--
-- Smallest rule that works: no new role, no new table, no new grants. The three people
-- are the members of the Leadership L10, who already hold `meeting_leadership`
-- (hub_admin implies it, as for every role). The page asks this one function and shows
-- the chart only when it returns true; it stops working the moment the grant is removed
-- or expires. Trade-off: anyone added to the Leadership L10 later also sees the org
-- chart. If that ever needs to differ, add an `org_chart_viewer` role and change only
-- the body of this function.
--
-- Scope: this gates only the NEW /meetings/org-chart page. The same seat names are in the old
-- /org-chart page's client code (untouched), so they stay visible to every hub user until
-- Paulyne decides what to do about that page.
--
-- Security invoker: it answers for the caller only (auth.uid() of the session) and reads
-- nothing but through app.has_role, which already ignores expired grants.

create function public.l10_can_view_org_chart()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce((select app.has_role('meeting_leadership')), false);
$$;

revoke all on function public.l10_can_view_org_chart() from public, anon;
grant execute on function public.l10_can_view_org_chart() to authenticated;
