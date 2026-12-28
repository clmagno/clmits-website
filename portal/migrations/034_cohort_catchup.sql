-- Catch-up deadline for a cohort (e.g. a batch that started before the portal,
-- or after missed classes): every project up to `catchup_through_week` is due
-- on `catchup_due_on` instead of its usual weekly date, if that's later.
-- Set from Admin -> Cohorts -> Schedule & Breaks. Both null = no catch-up.
alter table cohorts add column if not exists catchup_due_on date;
alter table cohorts add column if not exists catchup_through_week integer check (catchup_through_week is null or catchup_through_week >= 1);
