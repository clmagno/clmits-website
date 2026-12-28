-- Facilitators: staff who teach a cohort (users.role = 'instructor', shown as
-- "Facilitator" in the UI). They are never enrolled as students, so they stay
-- out of rosters, student counts, grades and payments. A facilitator only
-- sees the cohorts they are assigned to here (admins see all). Facilitators
-- are added to the cohort's Google Calendar invite and Drive folder by the
-- same class-access sync that handles students.
create table if not exists cohort_facilitators (
    cohort_id uuid not null references cohorts(id) on delete cascade,
    user_id uuid not null references users(id) on delete cascade,
    added_by uuid references users(id) on delete set null,
    added_at timestamptz not null default now(),
    primary key (cohort_id, user_id)
);

create index if not exists cohort_facilitators_user_idx on cohort_facilitators (user_id);
