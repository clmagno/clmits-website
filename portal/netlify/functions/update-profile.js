const { getDb } = require('./_lib/db');
const { getSessionUser } = require('./_lib/auth');
const { syncClassAccessQuietly } = require('./_lib/classAccess');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

exports.handler = async (event) => {
    if (event.httpMethod !== 'POST') {
        return { statusCode: 405, body: 'Method Not Allowed' };
    }

    const sessionUser = getSessionUser(event);
    if (!sessionUser) {
        return { statusCode: 401, body: JSON.stringify({ error: 'Not signed in.' }) };
    }

    let body;
    try {
        body = JSON.parse(event.body || '{}');
    } catch (err) {
        return { statusCode: 400, body: JSON.stringify({ error: 'Invalid request body' }) };
    }

    const fullName = String(body.fullName || '').trim().replace(/\s+/g, ' ');
    if (fullName.length < 2 || fullName.length > 120) {
        return { statusCode: 400, body: JSON.stringify({ error: 'Enter your full name.' }) };
    }

    const sql = getDb();
    await sql`update users set full_name = ${fullName} where id = ${sessionUser.id}`;

    // Optional: the Google account used for class recordings + calendar invites
    // (blank = the login email). Changing it moves Drive access and the invite.
    let googleEmail;
    if (body.googleEmail !== undefined) {
        googleEmail = String(body.googleEmail || '').trim().toLowerCase() || null;
        if (googleEmail && !EMAIL_RE.test(googleEmail)) {
            return { statusCode: 400, body: JSON.stringify({ error: 'Enter a valid Google account email, or leave it blank.' }) };
        }
        const [before] = await sql`select google_email from users where id = ${sessionUser.id}`;
        if ((before && before.google_email) !== googleEmail) {
            await sql`update users set google_email = ${googleEmail} where id = ${sessionUser.id}`;
            const cohorts = await sql`select cohort_id from cohort_enrollments where user_id = ${sessionUser.id} and status = 'active'`;
            for (const c of cohorts) await syncClassAccessQuietly(sql, c.cohort_id);
        }
    }

    return { statusCode: 200, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ok: true, fullName, googleEmail }) };
};
