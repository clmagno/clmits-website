-- Bootcamp content stored in the portal (slides, books, exercises, sample code),
-- per COURSE so every cohort of that course reuses it. Each file unlocks for a
-- cohort when that cohort's class for release_week has ended (_lib/courseFiles.js),
-- and is served view-only through course-file.js. Imported by
-- tools/import-de-bootcamp.js (matched on source_key, so re-imports update in place).
create table if not exists course_week_files (
    id uuid primary key default gen_random_uuid(),
    course_id uuid not null references courses(id) on delete cascade,
    week int check (week is null or week >= 1),          -- where it's listed (null = general)
    release_week int not null default 1 check (release_week >= 1),
    position int not null default 0,
    kind text not null check (kind in ('slides', 'book', 'exercises', 'code', 'data')),
    title text not null,
    filename text not null,
    content_type text not null,
    data_base64 text not null,
    size_bytes int not null,
    source_key text not null,
    created_at timestamptz not null default now(),
    unique (course_id, source_key)
);
create index if not exists course_week_files_course_idx on course_week_files(course_id, week, position);

-- Admin override: content up to this week is unlocked now, even before the class ends.
alter table cohorts add column if not exists unlocked_through_week int;
