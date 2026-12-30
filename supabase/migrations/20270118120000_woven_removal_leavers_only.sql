-- The Woven clean-up takes away Hub access and L10 seats only from people who left.
--
-- Twice a day l10.apply_woven_disabled_removals() removes the Hub roles and L10 seats of people whose Ask Sunny or Ask
-- Bubbles account is off and who have no other Ask account. It could not tell someone Woven terminated from someone an
-- admin turned off in that one app on the People page, so the second lost the Hub and their L10s too.
-- Now an Ask account that is off counts only when Woven terminated the person (woven_status 'terminated', which only the
-- Ask apps' Woven sync writes) or when their Hub login is itself off, as before.
--
-- Changes one condition in l10.woven_removal_plan() and nothing else; no access changes when it runs. The function is
-- edited in place because its file is not in this repo. It stops if the condition is not there exactly once.
-- Undo: the same replace with the two texts swapped.
do $do$
declare
  def text := pg_get_functiondef('l10.woven_removal_plan()'::regprocedure);
  old constant text := $t$bool_or(app_status = 'disabled' and woven_linked) any_disabled$t$;
  new constant text := $t$bool_or(app_status = 'disabled' and woven_linked and (woven_status = 'terminated'
             or exists (select 1 from l10.woven_users_for_email(woven_account_status.email) w join auth.users u on u.id = w.user_id
                         where u.deleted_at is not null or u.banned_until > now()))) any_disabled$t$;
begin
  if (length(def) - length(replace(def, old, ''))) <> length(old) then
    raise exception 'l10.woven_removal_plan() is not the version this change was written for';
  end if;
  execute replace(def, old, new);
end;
$do$;
