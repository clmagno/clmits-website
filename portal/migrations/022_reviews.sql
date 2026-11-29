-- Run against your existing Neon database after 021_jobs.sql.
--   psql $DATABASE_URL -f migrations/022_reviews.sql

-- Student reviews for the "What People Say" section on clmits.com.
-- Submitted through portal review.html -- either from a link shared on
-- Messenger (anyone, no login) or from inside the portal by an enrolled
-- student, in which case program/batch come from their cohort and the
-- review shows as a verified student. Nothing is public until an admin
-- approves it (admin/reviews.html). `suggestions` is private feedback for
-- the instructor and is never published.
create table if not exists reviews (
    id uuid primary key default gen_random_uuid(),
    full_name text not null,
    email text,
    program text not null,
    batch text,
    rating int not null check (rating between 1 and 5),
    comment text not null,
    suggestions text,
    consent_public boolean not null default false,
    user_id uuid references users(id) on delete set null,
    cohort_id uuid references cohorts(id) on delete set null,
    status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
    created_at timestamptz not null default now(),
    reviewed_at timestamptz
);

create index if not exists reviews_status_idx on reviews(status, created_at desc);
create unique index if not exists reviews_one_per_cohort_idx on reviews(user_id, cohort_id) where user_id is not null and cohort_id is not null;

-- Photos attached to a review (resized in the browser before upload, so
-- they're small). Stored as base64 text -- simple, and volumes are tiny.
create table if not exists review_photos (
    id uuid primary key default gen_random_uuid(),
    review_id uuid not null references reviews(id) on delete cascade,
    position int not null,
    content_type text not null,
    data_base64 text not null
);

create index if not exists review_photos_review_idx on review_photos(review_id);
