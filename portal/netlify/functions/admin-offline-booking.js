const crypto = require('crypto');
const { getDb } = require('./_lib/db');
const { getSessionUser } = require('./_lib/auth');
const { requireRole } = require('./_lib/roles');
const { getOffering } = require('./_lib/bootcampPricing');
const { parsePlan, applyPlan } = require('./_lib/registrationPlan');

// Admin-only. For a student added straight to a cohort (Cohorts -> + Register,
// e.g. paid in person or via Facebook) there's no clmits.com booking, so
// nothing to attach a payment plan to. This creates that booking -- an
// offline one, never tied to a PayMongo session -- with the agreed terms,
// after which it's managed on the Registrations page like any other
// (payment reminders, Mark as Paid, editing terms).
//   POST { userId, cohortId, tier: 'early_bird'|'standard', plan: {...parsePlan fields} }
const json = (statusCode, data) => ({ statusCode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });

exports.handler = async (event) => {
    if (event.httpMethod !== 'POST') return json(405, { error: 'Method Not Allowed' });
    const auth = await requireRole(getSessionUser(event), ['admin']);
    if (!auth.ok) return json(auth.statusCode, { error: auth.error });

    let body;
    try {
        body = JSON.parse(event.body || '{}');
    } catch (err) {
        return json(400, { error: 'Invalid request body' });
    }
    const pool = body.tier === 'standard' ? 'standard' : 'early_bird';
    const parsed = parsePlan(body.plan);
    if (parsed.error) return json(400, { error: parsed.error });

    const sql = getDb();
    const [row] = await sql`
        select u.full_name, u.email, u.phone, c.slug as offering_slug
        from cohort_enrollments ce
        join users u on u.id = ce.user_id
        join cohorts co on co.id = ce.cohort_id
        join courses c on c.id = co.course_id
        where ce.user_id = ${String(body.userId || '')} and ce.cohort_id = ${String(body.cohortId || '')}
    `;
    if (!row) return json(404, { error: 'This student is not in that cohort.' });
    if (!row.full_name) return json(400, { error: 'Add the student’s name first (roster → Edit).' });

    const [existing] = await sql`
        select id from bootcamp_registrations where lower(email) = lower(${row.email}) and offering_slug = ${row.offering_slug}
    `;
    if (existing) return json(409, { error: 'This student already has a booking — edit their terms on the Registrations page.', registrationId: existing.id });

    // Label it with the matching price tier (an installment one if there are monthly payments).
    const offering = getOffering(row.offering_slug);
    const tiers = offering ? Object.entries(offering.tiers).filter(([, t]) => t.pool === pool) : [];
    const wantsInstallments = parsed.plan.installmentCount > 0;
    const [tierKey, tier] = tiers.find(([k]) => /installment/.test(k) === wantsInstallments) || tiers[0] || [pool, { label: pool === 'standard' ? 'Standard Rate' : 'Early Bird' }];

    const dp = parsed.plan.downPaymentCentavos;
    const [reg] = await sql`
        insert into bootcamp_registrations
            (full_name, email, phone, offering_slug, tier, tier_label, amount_centavos, total_price_centavos,
             paymongo_checkout_session_id, status)
        values (${row.full_name}, ${row.email}, ${row.phone}, ${row.offering_slug}, ${tierKey}, ${tier.label},
                ${dp}, ${dp}, ${'manual-' + crypto.randomUUID()}, 'pending')
        returning id
    `;
    // Sets the real total, marks the down payment paid if received, and
    // creates the installment schedule -- same as "Save Terms Only".
    const result = await applyPlan(sql, reg.id, parsed.plan);
    if (result.error) return json(result.statusCode, { error: result.error });
    return json(201, { ok: true, registration: result.registration });
};
