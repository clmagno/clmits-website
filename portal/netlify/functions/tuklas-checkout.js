const { getDb } = require('./_lib/db');
const { getSessionUser } = require('./_lib/auth');
const { createCheckoutSession } = require('./_lib/paymongo');
const { PRICE_CENTAVOS, PERIOD_DAYS, DESCRIPTION } = require('./_lib/tuklas');

// Starts a PayMongo checkout for 30 days of Tuklas Family. The webhook
// (paymongo-webhook.js) extends users.tuklas_until once it is paid.
exports.handler = async (event) => {
    if (event.httpMethod !== 'POST') {
        return { statusCode: 405, body: 'Method Not Allowed' };
    }
    const sessionUser = getSessionUser(event);
    if (!sessionUser) {
        return { statusCode: 401, body: JSON.stringify({ error: 'Not signed in.' }) };
    }

    const portalUrl = process.env.PORTAL_URL || 'https://portal.clmits.com';
    const sql = getDb();

    let session;
    try {
        session = await createCheckoutSession({
            amountCentavos: PRICE_CENTAVOS,
            description: DESCRIPTION,
            successUrl: `${portalUrl}/tuklas.html?paid=1`,
            cancelUrl: `${portalUrl}/tuklas.html`,
            metadata: { user_id: sessionUser.id, product: 'tuklas-family' }
        });
    } catch (err) {
        return { statusCode: 502, body: JSON.stringify({ error: err.message || 'Could not start checkout.' }) };
    }

    await sql`
        insert into tuklas_payments (user_id, paymongo_checkout_session_id, amount_centavos, period_days, status)
        values (${sessionUser.id}, ${session.id}, ${PRICE_CENTAVOS}, ${PERIOD_DAYS}, 'pending')
    `;

    return {
        statusCode: 200,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ checkoutUrl: session.checkoutUrl })
    };
};
