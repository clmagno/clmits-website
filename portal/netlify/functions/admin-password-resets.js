const bcrypt = require('bcryptjs');
const { getDb } = require('./_lib/db');
const { getSessionUser } = require('./_lib/auth');
const { requireRole } = require('./_lib/roles');
const { generateTempPassword } = require('./_lib/tempPassword');
const { sendMail } = require('./_lib/email');
const { passwordResetEmail } = require('./_lib/emailTemplates');

const json = (statusCode, data) => ({ statusCode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });

// GET  -> pending requests + the last 20 handled
// POST {id, action:'reset'}   -> new temporary password, must change on next login, emailed to the student
// POST {id, action:'dismiss'} -> close without changing anything
exports.handler = async (event) => {
    const sessionUser = getSessionUser(event);
    const auth = await requireRole(sessionUser, ['admin']);
    if (!auth.ok) return json(auth.statusCode, { error: auth.error });
    const sql = getDb();

    if (event.httpMethod === 'GET') {
        const requests = await sql`
            select r.id, r.email, r.status, r.created_at, r.handled_at, u.full_name, h.full_name as handled_by_name
            from password_reset_requests r
            left join users u on u.id = r.user_id
            left join users h on h.id = r.handled_by
            where r.status = 'pending' or r.handled_at > now() - interval '30 days'
            order by (r.status = 'pending') desc, r.created_at desc
            limit 40
        `;
        return json(200, { requests });
    }

    if (event.httpMethod !== 'POST') return json(405, { error: 'Method Not Allowed' });
    let body;
    try { body = JSON.parse(event.body || '{}'); } catch (err) { return json(400, { error: 'Invalid request body' }); }

    const [req] = await sql`
        select r.id, r.status, r.user_id, u.email, u.full_name
        from password_reset_requests r join users u on u.id = r.user_id
        where r.id = ${String(body.id || '')}
    `;
    if (!req) return json(404, { error: 'Request not found.' });
    if (req.status !== 'pending') return json(409, { error: 'This request was already handled.' });

    if (body.action === 'dismiss') {
        await sql`update password_reset_requests set status = 'dismissed', handled_by = ${sessionUser.id}, handled_at = now() where id = ${req.id}`;
        return json(200, { ok: true });
    }

    if (body.action === 'reset') {
        const tempPassword = generateTempPassword();
        const hash = await bcrypt.hash(tempPassword, 10);
        await sql`update users set password_hash = ${hash}, must_change_password = true where id = ${req.user_id}`;
        await sql`update password_reset_requests set status = 'done', handled_by = ${sessionUser.id}, handled_at = now() where id = ${req.id}`;
        let emailed = false;
        try {
            const { subject, html } = passwordResetEmail({
                fullName: req.full_name, email: req.email, tempPassword,
                portalUrl: process.env.PORTAL_URL || 'https://portal.clmits.com'
            });
            await sendMail({ to: req.email, subject, html });
            emailed = true;
        } catch (err) {
            console.error('Password reset email failed', err);
        }
        // tempPassword is returned so the admin can pass it on by hand if the email failed.
        return json(200, { ok: true, emailed, tempPassword: emailed ? null : tempPassword });
    }

    return json(400, { error: 'Unknown action.' });
};
