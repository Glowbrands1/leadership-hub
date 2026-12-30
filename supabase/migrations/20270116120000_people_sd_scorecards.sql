-- The People page moves a salon's scorecard rows between the SD L10s (Madeline, 25 Dec 2026: "manage users and districts
-- ourselves ... updated on reporting, L10 scorecard, etc."). Until now each move was its own migration (20270114120000).
-- Hub admins only; both functions check hub_admin themselves, as the signed-in person.
--
-- A move takes the salon's rows with their history. Values are matched to the other page by week ending, so a week is never
-- read under another week's heading; a week only the first page has is added to the second, so no figure is lost. Both pages are saved the way an app save is: the version replaced is kept in
-- l10.meeting_state_history and the version goes up by one. Applying this moves nothing.
--
-- Rollback: drop the two functions. To undo one move, move the salon back.

-- The SD L10s and the salons that have rows on each scorecard ("Omaha Maple · YOY Revenue" is a row of Omaha Maple).
create function public.people_sd_scorecards()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  perform app._require_hub_admin();
  return (select coalesce(jsonb_agg(jsonb_build_object('key', m.key, 'name', m.name, 'salons', (
      select coalesce(jsonb_agg(s.salon order by s.salon), '[]'::jsonb) from (
        select distinct split_part(r ->> 'metric', ' · ', 1) as salon
          from l10.meeting_state st, jsonb_array_elements(coalesce(st.data -> 'scorecard', '[]'::jsonb)) r
         where st.meeting_key = m.key and strpos(r ->> 'metric', ' · ') > 1) s)) order by m.name), '[]'::jsonb)
    from l10.meetings m where m.key like 'stc-sd-%' and not l10.is_archived(m.key));
end;
$$;

-- Returns how many rows moved. Refuses anything that is not an SD L10, and a salon with no rows on the first one.
create function public.people_move_sd_salon(p_from text, p_to text, p_salon text, p_owner text)
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := app._require_hub_admin();
  who text := nullif(btrim(p_owner), '');
  src jsonb; dst jsonb; stay jsonb; moved jsonb; k text; axis jsonb;
begin
  if p_from = p_to or (select count(*) from l10.meetings m where m.key in (p_from, p_to) and m.key like 'stc-sd-%' and not l10.is_archived(m.key)) <> 2 then
    raise exception 'not two SD L10s' using errcode = 'PE006';
  end if;
  if who is null or length(who) > 80 then raise exception 'owner' using errcode = 'PE007'; end if;
  perform 1 from l10.meeting_state where meeting_key in (p_from, p_to) order by meeting_key for update;
  select data into src from l10.meeting_state where meeting_key = p_from;
  select data into dst from l10.meeting_state where meeting_key = p_to;
  if dst is null then raise exception 'no page' using errcode = 'PE008'; end if;

  -- Weeks with a figure for this salon that the other page does not have: added there, in date order, blank for its own rows.
  if exists (
    select 1 from jsonb_array_elements(coalesce(src -> 'scorecard', '[]'::jsonb)) r, jsonb_array_elements(r -> 'weeks') with ordinality w(v, i)
     where split_part(r ->> 'metric', ' · ', 1) = p_salon and w.v <> 'null'::jsonb
       and not coalesce(dst -> 'weekEndings', '[]'::jsonb) @> jsonb_build_array(src -> 'weekEndings' -> (w.i::int - 1))) then
    select jsonb_agg(e order by l10._week_ending_date(e), i) into axis from (
      select e, i from jsonb_array_elements_text(coalesce(dst -> 'weekEndings', '[]'::jsonb)) with ordinality d(e, i)
      union all
      select e, 0 from (select distinct e from jsonb_array_elements_text(coalesce(src -> 'weekEndings', '[]'::jsonb)) s(e)) n
       where not coalesce(dst -> 'weekEndings', '[]'::jsonb) @> jsonb_build_array(n.e)) a;
    -- Without a real date on every week and one heading per figure, the order cannot be known: nothing moves.
    if axis is null
       or exists (select 1 from jsonb_array_elements_text(axis) e group by e having count(*) > 1 or l10._week_ending_date(e) is null)
       or exists (select 1 from jsonb_array_elements(coalesce(src -> 'scorecard', '[]'::jsonb)) r, jsonb_array_elements(r -> 'weeks') with ordinality w(v, i)
                   where split_part(r ->> 'metric', ' · ', 1) = p_salon and w.v <> 'null'::jsonb and w.i > jsonb_array_length(coalesce(src -> 'weekEndings', '[]'::jsonb)))
       or exists (select 1 from jsonb_array_elements(coalesce(dst -> 'scorecard', '[]'::jsonb)) r, jsonb_array_elements(r -> 'weeks') with ordinality w(v, i)
                   where w.v <> 'null'::jsonb and w.i > jsonb_array_length(coalesce(dst -> 'weekEndings', '[]'::jsonb))) then
      raise exception 'weeks do not line up' using errcode = 'PE011';
    end if;
    dst := dst || jsonb_build_object('weekEndings', axis, 'weekCount', jsonb_array_length(axis), 'scorecard', (
      select coalesce(jsonb_agg(r || jsonb_build_object('weeks', (
               select jsonb_agg(coalesce(
                        (select r -> 'weeks' -> (s.i::int - 1)
                           from jsonb_array_elements(coalesce(dst -> 'weekEndings', '[]'::jsonb)) with ordinality s(e, i) where s.e = d.e limit 1), 'null'::jsonb) order by d.i)
                 from jsonb_array_elements(axis) with ordinality d(e, i))) order by o), '[]'::jsonb)
        from jsonb_array_elements(coalesce(dst -> 'scorecard', '[]'::jsonb)) with ordinality x(r, o)));
  end if;

  select coalesce(jsonb_agg(r order by o) filter (where split_part(r ->> 'metric', ' · ', 1) is distinct from p_salon), '[]'::jsonb),
         jsonb_agg(
           r || jsonb_build_object('owner', who, 'weeks', (
             select coalesce(jsonb_agg(coalesce(
                      (select r -> 'weeks' -> (s.i::int - 1)
                         from jsonb_array_elements(coalesce(src -> 'weekEndings', '[]'::jsonb)) with ordinality s(e, i)
                        where s.e = d.e limit 1), 'null'::jsonb) order by d.i), '[]'::jsonb)
               from jsonb_array_elements(coalesce(dst -> 'weekEndings', '[]'::jsonb)) with ordinality d(e, i)))
           order by o) filter (where split_part(r ->> 'metric', ' · ', 1) = p_salon and strpos(r ->> 'metric', ' · ') > 1)
    into stay, moved
    from jsonb_array_elements(coalesce(src -> 'scorecard', '[]'::jsonb)) with ordinality x(r, o);
  if moved is null then raise exception 'no rows' using errcode = 'PE009'; end if;
  -- The same salon on both pages would then have every row twice.
  if exists (select 1 from jsonb_array_elements(coalesce(dst -> 'scorecard', '[]'::jsonb)) r where split_part(r ->> 'metric', ' · ', 1) = p_salon) then
    raise exception 'already there' using errcode = 'PE010';
  end if;

  foreach k in array array[p_from, p_to] loop
    insert into l10.meeting_state_history (meeting_key, version, data, saved_at, saved_by)
    select meeting_key, version, data, updated_at, updated_by from l10.meeting_state where meeting_key = k;
    update l10.meeting_state
       set data = case when k = p_from then jsonb_set(data, '{scorecard}', stay)
                       else dst || jsonb_build_object('scorecard', coalesce(dst -> 'scorecard', '[]'::jsonb) || moved) end,
           version = version + 1, updated_at = now(), updated_by = me
     where meeting_key = k;
  end loop;
  return jsonb_array_length(moved);
end;
$$;

revoke all on function public.people_sd_scorecards(), public.people_move_sd_salon(text, text, text, text) from public, anon;
grant execute on function public.people_sd_scorecards(), public.people_move_sd_salon(text, text, text, text) to authenticated;
