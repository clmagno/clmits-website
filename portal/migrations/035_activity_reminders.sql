-- Project reminders to students (see netlify/functions/_lib/activityReminders.js).
-- auto_reminders: the daily 9 AM job emails students with pending projects
-- (2 days before a due date, the day after a missed one, then weekly while
-- overdue). Admins and the cohort's facilitators can also send them by hand.
alter table cohorts add column if not exists auto_reminders boolean not null default true;

create table if not exists activity_reminders (
    id uuid primary key default gen_random_uuid(),
    cohort_id uuid not null references cohorts(id) on delete cascade,
    user_id uuid not null references users(id) on delete cascade,
    kind text not null check (kind in ('due_soon', 'overdue', 'manual')),
    activity_ids uuid[] not null default '{}',
    sent_by uuid references users(id) on delete set null,
    sent_at timestamptz not null default now()
);

create index if not exists activity_reminders_cohort_user_idx on activity_reminders (cohort_id, user_id, sent_at desc);
