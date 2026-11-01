# Testing the Meetings tab on the real site, as a signed-in hub admin

Nothing in this branch has been run on the hosted site yet. Do this on a preview, or after release. Steps 4 and 7 **write real data**
(a test item and a test recap), so they use STC DM, and the clean-up is at the bottom.

1. **Before you start:** the site must have sign-in on (`SALON_DATA_SOURCE=supabase` and the two Leadership Hub Supabase settings) and `MEETINGS_DATA_SOURCE` must not be set (it is refused on production, but it would show fake data on a preview).
2. **Sign in as a hub admin.** The sidebar shows **Meetings**. `/meetings` shows five cards (Leadership, STC DM, BCS DM, BCS GM, Maintenance) with their member names.
3. **Open Leadership and compare with Lovable:** scorecard 11 metrics, newest week 10/25 (27 weeks back to 4/26); Rock Review 16 rocks (Show archived (6)); IDS 5 open issues and Show solved (100); Business Best lists Curt Bowen, Marissa Lempka, Madeline Patterson.
4. **Edit and reload (writes data):** open **STC DM**, add an issue called `TEST delete me`. The status goes "Saving…" then "All changes saved". Reload: it is still there. Delete it, reload: gone.
5. **Empty meetings do not write:** open **BCS DM** and **BCS GM**, wait 10 seconds, leave. In the database neither has a row in `l10.meeting_state` (see below).
6. **Two people:** with a second admin in another browser, on STC DM press **Start meeting** in the first. The second sees "<email> is leading" without controls; when the first changes section, the second follows within about 5 seconds; **Pause** works only for the leader.
7. **End a meeting and see the recap (writes data):** on STC DM go to **Conclude**, rate yourself, type `TEST` in the cascading message, press **End meeting & save recap**. Everyone sees "This meeting was ended and its recap saved". **Meeting recaps & to-dos** (top of `/meetings`) lists it.
8. **Export PDF** on Scorecard and on the recaps page: choose Save as PDF; the sidebar and buttons are not in it.
9. **No role:** sign in as someone without a meeting role (or ask one admin to view as a normal teammate): `/meetings` shows no meetings or "no access". They must never see the Leadership data.
10. **If anything looks wrong:** note the time and the meeting, do not retry, and tell QA. A message such as "Not saved" or "The recap was not saved" means nothing was written.

## Afterwards, in the database (read-only checks, Supabase SQL editor)

```sql
select meeting_key, version, updated_at from l10.meeting_state order by 1;          -- stc-dm up by 2 or 3 versions; bcs-dm and bcs-gm absent
select count(*) from l10.meeting_state_history;                                      -- 1 before the test, then one per replaced version
select meeting_key, held_at, rating_avg, cascade from l10.meeting_recaps order by held_at desc limit 3;  -- 9 recaps in total, the newest is the TEST one
```

Clean-up of the test recap (the app cannot delete recaps; run in the SQL editor as the project owner, with the id from the query above):
`delete from l10.meeting_recaps where meeting_key = 'stc-dm' and cascade = 'TEST';`
