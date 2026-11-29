-- Run against your existing Neon database after 016_installment_previous_links.sql.
--   psql $DATABASE_URL -f migrations/017_registration_plan_overrides.sql

-- Special discounts are agreed per person (outside the public price list),
-- so an admin can replace a registration's payment terms when adding the
-- registrant to a cohort (admin/bootcamp-registrations.html, see
-- _lib/registrationPlan.js): the down payment actually received, the
-- remaining balance, and how it's split into monthly installments. The
-- override rewrites amount_centavos / total_price_centavos and the unpaid
-- bootcamp_installments rows in place; these columns record that it
-- happened and why.
alter table bootcamp_registrations add column if not exists plan_note text;
alter table bootcamp_registrations add column if not exists plan_overridden_at timestamptz;
