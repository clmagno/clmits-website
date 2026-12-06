const { getDb } = require('./_lib/db');
const { notifyAdmins } = require('./_lib/adminNotify');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_FORM_MS = 2000;
const json = (statusCode, data) => ({ statusCode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });

// "Forgot password?" -- records a request and notifies the admins, who reset it
// from the Notifications page (admin-password-resets.js emails a temporary
// password). Always answers the same way, so it can't be used to find out
// which emails have accounts.
exports.handler = async (event) => {
    if (event.httpMethod !== 'POST') return json(405, { error: 'Method Not Allowed' });
    let body;
    try { body = JSON.parse(event.body || '{}'); } catch (err) { return json(400, { error: 'Invalid request body' }); }

    const done = json(200, { ok: true });
    // Bot checks (same as signup): honeypot + minimum time on the form.
    if (String(body.website || '').trim()) return done;
    if (!(Number(body.elapsedMs) >= MIN_FORM_MS)) return json(400, { error: 'Please take a moment, then try again.' });

    const email = String(body.email || '').trim().toLowerCase();
    if (!EMAIL_RE.test(email)) return json(400, { error: 'Enter a valid email address.' });

    const sql = getDb();
    const [user] = await sql`select id, full_name from users where email = ${email}`;
    if (!user) return done;

    // One open request per account is enough; don't re-notify on repeated clicks.
    const [open] = await sql`select id from password_reset_requests where user_id = ${user.id} and status = 'pending'`;
    if (open) return done;

    await sql`insert into password_reset_requests (email, user_id) values (${email}, ${user.id})`;
    await notifyAdmins(sql, {
        kind: 'password_reset',
        title: `Password reset request: ${user.full_name || email}`,
        body: `${email} asked for a new password. Reset it from Notifications to email them a temporary password.`,
        link: '/admin/notifications.html#resets'
    });
    return done;
};
