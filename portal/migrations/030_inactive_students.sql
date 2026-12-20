-- 030: remove inactive students from the admin side (admin-student-status.js).
--
-- Two steps, both from Admin > Students:
--   1. Deactivate (reversible): can't sign in, taken out of cohorts (calendar +
--      Drive access revoked), hidden from admin lists and counts. Restore undoes it.
--   2. Delete permanently (only for already-deactivated students): the account
--      and its learning data are deleted. Payments are KEPT (detached, with the
--      payer's email) so revenue and records stay intact.
alter table users add column if not exists deactivated_at timestamptz;
alter table users add column if not exists deactivated_reason text;

-- Enrollments switched off by a deactivation, so Restore puts back exactly those.
alter table cohort_enrollments add column if not exists paused_by_deactivation boolean not null default false;

-- Last time the student opened the portal (me.js, at most once an hour): helps spot inactive students.
alter table users add column if not exists last_seen_at timestamptz;

-- Payments survive an account deletion (was: on delete cascade).
alter table payments add column if not exists payer_email text;
update payments p set payer_email = u.email from users u where u.id = p.user_id and p.payer_email is null;
alter table payments alter column user_id drop not null;
alter table payments drop constraint if exists payments_user_id_fkey;
alter table payments add constraint payments_user_id_fkey foreign key (user_id) references users(id) on delete set null;

-- Emails of permanently deleted students, so their old bootcamp registrations
-- (linked by email, not by account) stay out of the admin lists.
create table if not exists removed_students (
    email text primary key,
    full_name text,
    reason text,
    deleted_at timestamptz not null default now(),
    deleted_by uuid references users(id) on delete set null
);

-- One place for "this email belongs to a removed student" checks.
create or replace view inactive_student_emails as
    select lower(email) as email from users where deactivated_at is not null
    union
    select lower(email) from removed_students;
