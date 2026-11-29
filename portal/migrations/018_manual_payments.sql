-- Run against your existing Neon database after 017_registration_plan_overrides.sql.
--   psql $DATABASE_URL -f migrations/018_manual_payments.sql

-- Bootcamp payments moved off PayMongo (commission) to the owner's personal
-- GCash, or cash in person. Nothing confirms those automatically, so an
-- admin marks each payment paid (admin-mark-paid.js) and records how it was
-- paid and the GCash reference number from the student's receipt screenshot.
-- Rows paid through PayMongo before the switch keep both columns null.
alter table bootcamp_registrations add column if not exists payment_method text;
alter table bootcamp_registrations add column if not exists payment_reference text;
alter table bootcamp_installments add column if not exists payment_method text;
alter table bootcamp_installments add column if not exists payment_reference text;
