const { getDb } = require('./_lib/db');
const { getSessionUser } = require('./_lib/auth');
const { requireRole } = require('./_lib/roles');
const { sendMail } = require('./_lib/email');

// Admin-only. Sends the installment payment reminder the admin drafted and
// edited on admin/bootcamp-registrations.html ("Payment Message" -> "Send
// Email"). The text is the admin's own; the recipient is always the
// registrant's address on file, never one supplied by the client, so this
// can't be used to email arbitrary people.
function escapeHtml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// Plain text -> simple HTML: keep line breaks, make bare URLs clickable.
function textToHtml(text) {
    const linked = escapeHtml(text).replace(/https?:\/\/[^\s<]+/g, (url) => `<a href="${url}">${url}</a>`);
    return `<meta charset="UTF-8"><div style="font-family: Arial, Helvetica, sans-serif; font-size: 15px; line-height: 1.6; color: #111;">${linked.replace(/\r?\n/g, '<br>')}</div>`;
}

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

    const installmentId = String(body.installmentId || '').trim();
    const subject = String(body.subject || '').trim().slice(0, 200);
    const text = String(body.body || '').trim().slice(0, 10000);
    if (!installmentId || !subject || !text) {
        return { statusCode: 400, body: JSON.stringify({ error: 'Subject and message are required.' }) };
    }

    const sql = getDb();
    const [row] = await sql`
        select bi.id, bi.status, r.email
        from bootcamp_installments bi join bootcamp_registrations r on r.id = bi.registration_id
        where bi.id = ${installmentId}
    `;
    if (!row) {
        return { statusCode: 404, body: JSON.stringify({ error: 'Installment not found.' }) };
    }
    if (row.status === 'paid') {
        return { statusCode: 409, body: JSON.stringify({ error: 'This installment is already paid — no reminder needed.' }) };
    }

    try {
        await sendMail({ to: row.email, subject, html: textToHtml(text) });
    } catch (err) {
        return { statusCode: 502, body: JSON.stringify({ error: `Email failed to send: ${err.message}` }) };
    }

    // 'pending' = reminder sent, awaiting payment (shown as "Awaiting Payment").
    await sql`update bootcamp_installments set status = 'pending' where id = ${installmentId} and status = 'scheduled'`;

    return {
        statusCode: 200,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ok: true, sentTo: row.email })
    };
};
