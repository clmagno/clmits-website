const { getDb } = require('./_lib/db');
const { getSessionUser } = require('./_lib/auth');
const { PRICE_CENTAVOS, PERIOD_DAYS, tuklasUrl } = require('./_lib/tuklas');

// The signed-in parent's Tuklas Family status, for tuklas.html.
exports.handler = async (event) => {
    if (event.httpMethod !== 'GET') {
        return { statusCode: 405, body: 'Method Not Allowed' };
    }
    const sessionUser = getSessionUser(event);
    if (!sessionUser) {
        return { statusCode: 401, body: JSON.stringify({ error: 'Not signed in.' }) };
    }

    const sql = getDb();
    const [me] = await sql`select tuklas_until, deactivated_at from users where id = ${sessionUser.id}`;
    if (!me || me.deactivated_at) {
        return { statusCode: 401, body: JSON.stringify({ error: 'This account is inactive.' }) };
    }
    const active = Boolean(me.tuklas_until && new Date(me.tuklas_until) > new Date());

    return {
        statusCode: 200,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
        body: JSON.stringify({
            active,
            until: me.tuklas_until,
            priceCentavos: PRICE_CENTAVOS,
            periodDays: PERIOD_DAYS,
            tuklasUrl: tuklasUrl()
        })
    };
};
