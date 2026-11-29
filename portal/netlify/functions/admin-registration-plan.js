const { getDb } = require('./_lib/db');
const { getSessionUser } = require('./_lib/auth');
const { requireRole } = require('./_lib/roles');
const { parsePlan, applyPlan } = require('./_lib/registrationPlan');

// Admin-only. Replaces one registration's payment terms (special discount)
// without enrolling anyone or sending email -- "Save Terms Only" on
// admin/bootcamp-registrations.html. See _lib/registrationPlan.js.
exports.handler = async (event) => {
    if (event.httpMethod !== 'POST') {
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

    const registrationId = String(body.registrationId || '').trim();
    if (!registrationId) {
        return { statusCode: 400, body: JSON.stringify({ error: 'Missing registrationId.' }) };
    }

    const parsed = parsePlan(body.plan);
    if (parsed.error) {
        return { statusCode: 400, body: JSON.stringify({ error: parsed.error }) };
    }

    const result = await applyPlan(getDb(), registrationId, parsed.plan);
    if (result.error) {
        return { statusCode: result.statusCode, body: JSON.stringify({ error: result.error }) };
    }

    return {
        statusCode: 200,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ok: true, registration: result.registration })
    };
};
