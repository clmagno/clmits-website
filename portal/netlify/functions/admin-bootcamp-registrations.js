const { getDb } = require('./_lib/db');
const { getSessionUser } = require('./_lib/auth');
const { requireRole } = require('./_lib/roles');
const { GCASH, paymentReference } = require('./_lib/manualPayment');

// Admin-only -- exposes registrant PII (name, email, phone) and payment data.
exports.handler = async (event) => {
    if (event.httpMethod !== 'GET') {
        return { statusCode: 405, body: 'Method Not Allowed' };
    }

    const sessionUser = getSessionUser(event);
    const auth = await requireRole(sessionUser, ['admin']);
    if (!auth.ok) {
        return { statusCode: auth.statusCode, body: JSON.stringify({ error: auth.error }) };
    }

    const sql = getDb();
    const registrations = await sql`
        select id, full_name, email, phone, offering_slug, tier, tier_label,
               amount_centavos, total_price_centavos, currency, status, created_at, paid_at,
               reminder_count, last_reminded_at, plan_note, plan_overridden_at,
               payment_method, payment_reference,
               exists (select 1 from inactive_student_emails i where i.email = lower(r.email)) as inactive_student
        from bootcamp_registrations r
        where ${Boolean((event.queryStringParameters || {}).includeInactive)}
           or not exists (select 1 from inactive_student_emails i where i.email = lower(r.email))
        order by created_at desc
    `;

    const installments = await sql`
        select id, registration_id, position, label, amount_centavos, status, paid_at,
               payment_method, payment_reference
        from bootcamp_installments
        order by registration_id, position
    `;

    const installmentsByRegistration = new Map();
    for (const row of installments) {
        if (!installmentsByRegistration.has(row.registration_id)) {
            installmentsByRegistration.set(row.registration_id, []);
        }
        installmentsByRegistration.get(row.registration_id).push(row);
    }

    const registrationsWithPlan = registrations.map((r) => ({
        ...r,
        reference: paymentReference(r.id),
        installments: installmentsByRegistration.get(r.id) || []
    }));

    const bookPurchases = await sql`
        select id, full_name, email, book_slug, amount_centavos, status, created_at, paid_at
        from book_purchases
        order by created_at desc
    `;

    return {
        statusCode: 200,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ registrations: registrationsWithPlan, bookPurchases, gcash: GCASH })
    };
};
