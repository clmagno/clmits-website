-- Run against your existing Neon database after 023_review_display.sql.
--   psql $DATABASE_URL -f migrations/024_certificates.sql

-- Completed cohorts and certificates of completion.
-- A cohort with completed_on set is finished: its students see recordings
-- and resources (cohort_materials), and download their own certificate
-- (certificate.html), rendered on the certificate template with the details
-- below. Past batches (e.g. DE Bootcamp Batch 1) are created as cohorts,
-- marked completed, and their students invited one by one.
alter table cohorts add column if not exists completed_on date;
alter table cohorts add column if not exists certificate_title text;      -- e.g. "Data Engineering Bootcamp"
alter table cohorts add column if not exists certificate_prefix text;     -- e.g. "DEB202607" -> DEB202607001, 002, ...
alter table cohorts add column if not exists certificate_template text not null default 'de-bootcamp'; -- public/img/certificates/<name>.png

-- Per student: the certificate number (unique, publicly verifiable at
-- verify.html) and the name exactly as printed (defaults to users.full_name).
alter table cohort_enrollments add column if not exists certificate_no text;
alter table cohort_enrollments add column if not exists certificate_name text;
create unique index if not exists cohort_enrollments_certificate_no_idx
    on cohort_enrollments(certificate_no) where certificate_no is not null;
