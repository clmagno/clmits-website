-- Run against your existing Neon database after 020_cohort_materials.sql.
--   psql $DATABASE_URL -f migrations/021_jobs.sql

-- Job Hunt: postings shown to students, matched against the skills they've
-- demonstrated in graded activities (019). Filled daily by jobs-ingest.js
-- from public job APIs that permit redisplay with credit + a link back
-- (Jobicy, Remotive), plus jobs an admin adds by hand (source 'manual' --
-- e.g. local roles spotted on JobStreet/LinkedIn, which can't be scraped).
create table if not exists jobs (
    id uuid primary key default gen_random_uuid(),
    source text not null,               -- jobicy | remotive | manual
    external_id text not null,          -- the source's own id (manual: a uuid)
    title text not null,
    company text,
    location text,
    job_type text,
    level text,
    salary text,
    url text not null,                  -- always the original posting; "Apply" goes here
    description text,                   -- plain-text excerpt, never source HTML
    skills text[] not null default '{}',-- canonical names from _lib/jobSkills.js
    ph_friendly boolean not null default false, -- open to applicants in the Philippines
    featured boolean not null default false,    -- pinned "Recommended by CLMITS"
    hidden boolean not null default false,      -- admin removed it from students' view
    active boolean not null default true,       -- still listed at the source
    posted_at timestamptz,
    fetched_at timestamptz not null default now(),
    created_at timestamptz not null default now(),
    unique (source, external_id)
);

create index if not exists jobs_visible_idx on jobs(active, hidden, posted_at desc);
