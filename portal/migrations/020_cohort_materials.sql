-- Run against your existing Neon database after 019_activities_and_submissions.sql.
--   psql $DATABASE_URL -f migrations/020_cohort_materials.sql

-- Class materials shown to a cohort's students on their dashboard, grouped
-- by week: session recordings (unlisted YouTube or a Google Drive file,
-- played inside the portal), slides, sample code, and any other links
-- (portfolio examples, docs). Per cohort, because each run has its own
-- recordings. week null = general resources for the whole run.
create table if not exists cohort_materials (
    id uuid primary key default gen_random_uuid(),
    cohort_id uuid not null references cohorts(id) on delete cascade,
    week int check (week is null or week >= 1),
    kind text not null check (kind in ('recording', 'slides', 'code', 'link')),
    title text not null,
    url text not null,
    created_at timestamptz not null default now()
);

create index if not exists cohort_materials_cohort_idx on cohort_materials(cohort_id);
