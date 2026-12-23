-- Tuklas (tuklas.clmits.com) family subscription, sold through the portal.
--   psql $DATABASE_URL -f migrations/031_tuklas_subscriptions.sql
--
-- Same "pay to extend" model as the masterclass subscription: each paid
-- checkout adds 30 days. Tuklas itself learns the expiry two ways: the
-- portal pushes it after each payment, and the signed "Open Tuklas" link
-- carries it every time the parent opens Tuklas from the portal.
alter table users add column if not exists tuklas_until timestamptz;

create table if not exists tuklas_payments (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references users(id) on delete cascade,
    paymongo_checkout_session_id text unique not null,
    amount_centavos int not null,
    currency text not null default 'PHP',
    status text not null default 'pending', -- pending | paid | failed
    period_days int not null default 30,
    created_at timestamptz not null default now(),
    paid_at timestamptz
);

-- Comp a family (testing, or a gift) without checkout:
--   update users set tuklas_until = now() + interval '30 days' where email = 'parent@example.com';
-- They see it on their next "Open Tuklas".
