-- Class access through Google (_lib/classAccess.js): every active student of a
-- cohort is a guest on the cohort's Google Calendar series (so their own calendar
-- reminds them before each class) and a viewer of its private Drive sync folder
-- (so recordings play in the portal without making the folder public).

-- Optional: the Google account a student uses, if different from their login email.
alter table users add column if not exists google_email text;

-- Drive viewer permissions the portal granted, so it can remove exactly those.
create table if not exists cohort_access_grants (
    cohort_id uuid not null references cohorts(id) on delete cascade,
    email text not null,
    drive_permission_id text,
    error text,
    updated_at timestamptz not null default now(),
    primary key (cohort_id, email)
);

alter table cohorts add column if not exists access_synced_at timestamptz;
alter table cohorts add column if not exists access_sync_error text;
