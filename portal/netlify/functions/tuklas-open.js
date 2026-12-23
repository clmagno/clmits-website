const { getDb } = require('./_lib/db');
const { getSessionUser } = require('./_lib/auth');
const { openUrl } = require('./_lib/tuklas');

// Returns a short-lived signed link that signs the parent into Tuklas
// (creating their Tuklas account the first time). POST so the link is never
// fetched by prefetchers or left in a cached GET.
exports.handler = async (event) => {
    if (event.httpMethod !== 'POST') {
        return { statusCode: 405, body: 'Method Not Allowed' };
    }
    const sessionUser = getSessionUser(event);
    if (!sessionUser) {
        return { statusCode: 401, body: JSON.stringify({ error: 'Not signed in.' }) };
    }

    const sql = getDb();
    const [me] = await sql`select id, email, full_name, tuklas_until, deactivated_at from users where id = ${sessionUser.id}`;
    if (!me || me.deactivated_at) {
        return { statusCode: 401, body: JSON.stringify({ error: 'This account is inactive.' }) };
    }

    let url;
    try {
        url = openUrl(me);
    } catch (err) {
        console.error(err);
        return { statusCode: 500, body: JSON.stringify({ error: 'Tuklas is not connected yet. Please try again later.' }) };
    }
    return {
        statusCode: 200,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
        body: JSON.stringify({ url })
    };
};
