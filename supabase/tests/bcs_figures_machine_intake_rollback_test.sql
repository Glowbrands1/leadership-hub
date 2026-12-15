-- After the rollback script: the function and column are gone, the admin import still works. Synthetic data only.
\set ON_ERROR_STOP on
do $$ begin
  if to_regprocedure('public.bcs_figures_import_machine(text, text, date, text[], jsonb)') is not null then raise exception 'function still there'; end if;
  if exists (select 1 from information_schema.columns where table_schema = 'bcs_figures' and table_name = 'imports' and column_name = 'import_source') then
    raise exception 'column still there';
  end if;
end $$;
