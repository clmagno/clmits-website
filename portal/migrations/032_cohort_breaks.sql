-- 032: class breaks -- holidays, a cancelled week, typhoon days.
--
-- A break is a date range with no class for one cohort. The schedule engine
-- (netlify/functions/_lib/schedule.js) skips those days and slides the
-- remaining classes forward, so everything tied to "week N" follows the
-- classes that actually happen: due dates, content unlocks, recordings'
-- week, the review deadline, the final class, and the Google Calendar series.
--
-- Students hear about it automatically (class-notices-scheduled.js, daily):
--   - announcement: when the admin adds it ("email now"), or 3 days before it starts
--   - resume reminder: 2 days before the first class after it
-- auto_notify = false turns both off for that break.
create table if not exists cohort_breaks (
    id uuid primary key default gen_random_uuid(),
    cohort_id uuid not null references cohorts(id) on delete cascade,
    starts_on date not null,
    ends_on date not null,
    reason text not null default 'No class',
    message text,                       -- advice for students: what to do meanwhile
    auto_notify boolean not null default true,
    announced_at timestamptz,
    resume_reminded_at timestamptz,
    created_by uuid references users(id) on delete set null,
    created_at timestamptz not null default now(),
    check (ends_on >= starts_on)
);
create index if not exists cohort_breaks_cohort_idx on cohort_breaks(cohort_id, starts_on);

-- The Calendar recurrence the portal last applied (so it only patches the
-- event, and re-notifies guests, when the schedule really changed).
alter table cohorts add column if not exists calendar_schedule text;
