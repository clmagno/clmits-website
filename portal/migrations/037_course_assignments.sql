-- Run against your existing Neon database after 036_private_courses.sql.
--   psql $DATABASE_URL -f migrations/037_course_assignments.sql

-- Workplace assignments for self-paced (private) courses: a learner does a
-- module's "Apply it to your project" task on their real work and submits it
-- here; a coach (admin or facilitator) accepts it or returns it for revision.
-- Reuses activities/submissions (019). Cohort work is unchanged: those rows
-- keep a cohort_id; course-level rows have cohort_id null.

-- The module an activity belongs to (null = course-level, as before).
alter table activities add column if not exists module_id uuid references modules(id) on delete set null;
-- Full task text (markdown); description stays the one-line summary.
alter table activities add column if not exists instructions text;
-- What the coach checks, shown to the learner too: ["criterion", ...].
alter table activities add column if not exists rubric jsonb not null default '[]'::jsonb;
-- Stable key for importers (e.g. 'lgupm-07'), so re-imports update in place.
alter table activities add column if not exists source_key text;
create unique index if not exists activities_course_source_key_idx on activities (course_id, source_key) where source_key is not null;
create index if not exists activities_module_idx on activities (module_id);

-- Course-level submissions have no cohort, and may be a written answer
-- instead of (or as well as) a link.
alter table submissions alter column cohort_id drop not null;
alter table submissions alter column url drop not null;
alter table submissions add column if not exists response text;
alter table submissions add column if not exists updated_at timestamptz;
do $$ begin
    alter table submissions add constraint submissions_has_content check (url is not null or response is not null);
exception when duplicate_object then null; end $$;

-- The 019 unique (activity_id, user_id, cohort_id) still covers cohort work
-- (NULLs never collide there); this one keeps one course-level submission per
-- learner per activity.
create unique index if not exists submissions_course_level_idx on submissions (activity_id, user_id) where cohort_id is null;

-- Revision history: every submit and every review, oldest first, so a
-- returned-and-resubmitted assignment keeps its earlier feedback.
create table if not exists submission_events (
    id uuid primary key default gen_random_uuid(),
    submission_id uuid not null references submissions(id) on delete cascade,
    actor_id uuid references users(id) on delete set null,
    kind text not null check (kind in ('submitted', 'accepted', 'returned')),
    response text,
    url text,
    feedback text,
    score int,
    created_at timestamptz not null default now()
);
create index if not exists submission_events_submission_idx on submission_events (submission_id, created_at);
