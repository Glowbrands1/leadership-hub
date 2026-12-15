-- Rollback for supabase/migrations/20270103120000_bcs_figures_machine_intake.sql (DRAFT). Run only if that migration was applied
-- and has to be undone; take BCS_INTAKE_SECRET out of Vercel first so /api/reporting/bcs-intake answers 404.
--
-- Figures already uploaded by the nightly build stay (they are ordinary bcs_figures.imports / facts rows, imported_by NULL);
-- only the record of which imports came from the machine (import_source) is lost. To remove those uploads as well, run the
-- commented delete BEFORE dropping the column (facts go with their import: on delete cascade).

begin;
-- delete from bcs_figures.imports where import_source = 'machine';
drop function if exists public.bcs_figures_import_machine(text, text, date, text[], jsonb);
alter table bcs_figures.imports drop column if exists import_source;
commit;
