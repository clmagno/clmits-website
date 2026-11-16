-- Run against your existing Neon database after 015_offering_promos.sql.
--   psql $DATABASE_URL -f migrations/016_installment_previous_links.sql

-- "Resend Link" on an installment mints a fresh PayMongo checkout session.
-- Keep the replaced session ids so the webhook still credits a payment made
-- through a link the student received earlier -- same approach as
-- bootcamp_registrations.previous_checkout_session_ids (013).
alter table bootcamp_installments add column if not exists previous_checkout_session_ids text[] not null default '{}';
