const { getDb } = require('./_lib/db');
const { getSessionUser } = require('./_lib/auth');
const { requireRole } = require('./_lib/roles');

// Admin-only. Bootcamp payments arrive by GCash or cash (manualPayment.js),
// which nothing confirms automatically -- once the student's receipt
// screenshot checks out, the admin marks the payment paid here.
//   { type: 'registration', id, method, reference }  -- the first payment
//   { type: 'installment',  id, method, reference }  -- a later scheduled one
// method: 'gcash' | 'cash'. reference: the GCash reference number (optional).
const METHODS = ['gcash', 'cash'];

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

    const type = String(body.type || '');
    const id = String(body.id || '').trim();
    const method = String(body.method || '');
    const reference = body.reference ? String(body.reference).trim().slice(0, 100) : null;

    if (!['registration', 'installment'].includes(type) || !id || !METHODS.includes(method)) {
        return { statusCode: 400, body: JSON.stringify({ error: 'Missing payment type, id, or method.' }) };
    }

    const sql = getDb();
    // The status guard makes a double click (or a payment that was already
    // confirmed) a no-op instead of overwriting the original paid_at.
    const [row] = type === 'registration'
        ? await sql`
            update bootcamp_registrations
            set status = 'paid', paid_at = now(), payment_method = ${method}, payment_reference = ${reference}
            where id = ${id} and status <> 'paid'
            returning id, status, paid_at, payment_method, payment_reference`
        : await sql`
            update bootcamp_installments
            set status = 'paid', paid_at = now(), payment_method = ${method}, payment_reference = ${reference}
            where id = ${id} and status <> 'paid'
            returning id, status, paid_at, payment_method, payment_reference`;

    if (!row) {
        return { statusCode: 409, body: JSON.stringify({ error: 'Already marked paid (or not found).' }) };
    }

    return {
        statusCode: 200,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ok: true, payment: row })
    };
};
