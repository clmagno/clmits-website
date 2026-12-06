const { getDb } = require('./_lib/db');
const { syncClassAccessQuietly } = require('./_lib/classAccess');
const { getSessionUser } = require('./_lib/auth');
const { requireRole } = require('./_lib/roles');
const { normalizeCertNo } = require('./_lib/certificates');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Admin-only. Edits an attendee's profile fields and their enrollment's
// tier/status for one specific cohort -- same stricter PII gating as the
// rest of the cohort/roster surface. Always sends the full set of fields
// (not a partial patch), matching admin-course.js's save-the-whole-form
// pattern elsewhere in this codebase.
exports.handler = async (event) => {
    if (event.httpMethod !== 'PATCH') {
        return { statusCode: 405, body: 'Method Not Allowed' };
    }

    const sessionUser = getSessionUser(event);
    const auth = await requireRole(sessionUser, ['admin']);
    if (!auth.ok) {
        return { statusCode: auth.statusCode, body: JSON.stringify({ error: auth.error }) };
    }

    let body;
    try {
        body = JSON.parse(event.body || '{}');
    } catch (err) {
        return { statusCode: 400, body: JSON.stringify({ error: 'Invalid request body' }) };
    }

    const userId = String(body.userId || '').trim();
    const cohortId = String(body.cohortId || '').trim();
    const fullName = String(body.fullName || '').trim();
    const phone = body.phone ? String(body.phone).trim() : null;
    const email = String(body.email || '').trim().toLowerCase();
    const tier = String(body.tier || '').trim();
    const status = String(body.status || '').trim();
    // Certificate fields (completed cohorts): number + name exactly as printed.
    const cert = normalizeCertNo(body.certificateNo);
    if (cert.error) return { statusCode: 400, body: JSON.stringify({ error: cert.error }) };
    const certificateName = body.certificateName ? String(body.certificateName).trim().slice(0, 120) : null;

    if (!userId || !cohortId || !fullName || !EMAIL_RE.test(email) || !['early_bird', 'standard'].includes(tier) || !['active', 'removed'].includes(status)) {
        return { statusCode: 400, body: JSON.stringify({ error: 'Name, a valid email, a tier, and a status are all required.' }) };
    }

    const sql = getDb();

    const [enrollment] = await sql`select user_id from cohort_enrollments where user_id = ${userId} and cohort_id = ${cohortId}`;
    if (!enrollment) {
        return { statusCode: 404, body: JSON.stringify({ error: 'This attendee is not enrolled in that cohort.' }) };
    }

    const [emailOwner] = await sql`select id from users where email = ${email} and id != ${userId}`;
    if (emailOwner) {
        return { statusCode: 409, body: JSON.stringify({ error: 'Another account already uses that email.' }) };
    }

    await sql`update users set full_name = ${fullName}, phone = ${phone}, email = ${email} where id = ${userId}`;
    if (cert.value) {
        const [taken] = await sql`select 1 from cohort_enrollments where certificate_no = ${cert.value} and not (user_id = ${userId} and cohort_id = ${cohortId})`;
        if (taken) return { statusCode: 409, body: JSON.stringify({ error: `Certificate number ${cert.value} is already used by someone else.` }) };
    }
    await sql`
        update cohort_enrollments
        set tier = ${tier}, status = ${status}, certificate_no = ${cert.value}, certificate_name = ${certificateName}
        where user_id = ${userId} and cohort_id = ${cohortId}
    `;
    // Removed students lose the calendar invite + Drive access; email changes move them.
    await syncClassAccessQuietly(sql, cohortId);

    return { statusCode: 200, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ok: true }) };
};
