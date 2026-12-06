const crypto = require('crypto');
const { getDb } = require('./_lib/db');
const { GCASH, paymentReference } = require('./_lib/manualPayment');
const { reservationReceivedEmail } = require('./_lib/emailTemplates');
const { sendMail } = require('./_lib/email');
const { getTier, resolveOffering } = require('./_lib/bootcampPricing');
const { getOfferingSlots } = require('./_lib/slots');
const { getPricingOverride } = require('./_lib/pricingOverrides');
const { notifyAdmins } = require('./_lib/adminNotify');

// Called cross-origin from clmits.com (a separate static site/domain), not
// from a portal.clmits.com page -- unlike every other function here, this
// one needs CORS headers and has no session/login requirement at all. It's a
// guest checkout: the bootcamps are live cohorts, not subscription content,
// so there's no portal account to tie the registration to.
const ALLOWED_ORIGINS = ['https://clmits.com', 'https://www.clmits.com'];

function corsHeaders(event) {
    const origin = (event.headers && (event.headers.origin || event.headers.Origin)) || '';
    const allowOrigin = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
    return {
        'Access-Control-Allow-Origin': allowOrigin,
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Content-Type': 'application/json'
    };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

exports.handler = async (event) => {
    const headers = corsHeaders(event);

    if (event.httpMethod === 'OPTIONS') {
        return { statusCode: 204, headers, body: '' };
    }
    if (event.httpMethod !== 'POST') {
        return { statusCode: 405, headers, body: JSON.stringify({ error: 'Method Not Allowed' }) };
    }

    let body;
    try {
        body = JSON.parse(event.body || '{}');
    } catch (err) {
        return { statusCode: 400, headers, body: JSON.stringify({ error: 'Invalid request.' }) };
    }

    const fullName = String(body.fullName || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const phone = String(body.phone || '').trim();
    const offeringSlug = String(body.offeringSlug || '').trim();
    const tierKey = String(body.tier || '').trim();

    if (!fullName || !email || !offeringSlug || !tierKey) {
        return { statusCode: 400, headers, body: JSON.stringify({ error: 'Please fill in your name and email.' }) };
    }
    if (!EMAIL_RE.test(email)) {
        return { statusCode: 400, headers, body: JSON.stringify({ error: 'That email address doesn’t look right.' }) };
    }

    const sql = getDb();
    const slots = await getOfferingSlots(sql, offeringSlug);
    const override = await getPricingOverride(sql, offeringSlug);

    const tier = getTier(offeringSlug, tierKey, slots, override);
    if (!tier) {
        const resolved = resolveOffering(offeringSlug, slots, override);
        const match = resolved && resolved.tiers.find((t) => t.key === tierKey);
        const error = match && match.status === 'sold_out'
            ? 'Sorry — those slots just filled up. Please refresh the page to see what’s still available.'
            : 'That pricing option isn’t available anymore. Please refresh the page and try again.';
        return { statusCode: 409, headers, body: JSON.stringify({ error }) };
    }

    // Payment is GCash or cash, not PayMongo (manualPayment.js): the
    // registration is saved unpaid and the registrant gets the instructions
    // on reserved.html and by email; an admin marks it paid once the receipt
    // screenshot comes in. Only the first installment is due now (the down
    // payment, or the full amount for a single-payment tier); the rest are
    // scheduled in bootcamp_installments.
    const firstInstallment = tier.installments[0];
    const remainingInstallments = tier.installments.slice(1);

    // paymongo_checkout_session_id is unique + not null from the PayMongo
    // days; a 'manual-' placeholder never matches a webhook event.
    const [registration] = await sql`
        insert into bootcamp_registrations
            (full_name, email, phone, offering_slug, tier, tier_label, amount_centavos, total_price_centavos, paymongo_checkout_session_id, status)
        values
            (${fullName}, ${email}, ${phone || null}, ${offeringSlug}, ${tierKey}, ${tier.label}, ${firstInstallment.amountCentavos}, ${tier.totalCentavos}, ${'manual-' + crypto.randomUUID()}, 'pending')
        returning id
    `;

    for (let i = 0; i < remainingInstallments.length; i++) {
        const installment = remainingInstallments[i];
        await sql`
            insert into bootcamp_installments (registration_id, position, label, amount_centavos, status)
            values (${registration.id}, ${i + 2}, ${installment.label}, ${installment.amountCentavos}, 'scheduled')
        `;
    }

    const reference = paymentReference(registration.id);
    await notifyAdmins(sql, {
        kind: 'registration',
        title: `New registration: ${fullName}`,
        body: `${tier.offeringTitle} · ${tier.label}\nDue now: ₱${(firstInstallment.amountCentavos / 100).toLocaleString('en-US')} · Ref ${reference}\n${email}${phone ? ` · ${phone}` : ''}`,
        link: '/admin/bootcamp-registrations.html'
    });
    let emailSent = false;
    try {
        const { subject, html } = reservationReceivedEmail({
            fullName,
            offeringTitle: tier.offeringTitle,
            tierLabel: tier.label,
            amountDueCentavos: firstInstallment.amountCentavos,
            totalCentavos: tier.totalCentavos,
            reference,
            note: tier.note
        });
        await sendMail({ to: email, subject, html });
        emailSent = true;
    } catch (err) {
        // The reservation is saved and reserved.html shows the same
        // instructions -- an email failure mustn't fail the request.
        console.error('Failed to send reservation email', err);
    }

    return {
        statusCode: 200,
        headers,
        body: JSON.stringify({
            reserved: true,
            reference,
            amountDueCentavos: firstInstallment.amountCentavos,
            gcashNumber: GCASH.number,
            gcashName: GCASH.name,
            emailSent
        })
    };
};
