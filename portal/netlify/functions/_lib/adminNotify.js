const { sendMail } = require('./email');

// Every admin-facing event goes through notifyAdmins(): it always lands in the
// in-app feed (bell + Notifications page), then goes out by browser push and/or
// email to each admin according to their settings (admin_notification_prefs;
// no row = these defaults).
const KINDS = {
    password_reset: { label: 'Password reset requests', email: true, push: true },
    registration: { label: 'New bootcamp registrations', email: false, push: true },
    payment: { label: 'Online payments received', email: true, push: true },
    review: { label: 'Reviews to approve', email: false, push: true },
    comment: { label: 'Student comments', email: false, push: true },
    submission: { label: 'Activity submissions', email: false, push: true },
    signup: { label: 'New student accounts', email: false, push: true },
    schedule: { label: 'Class break emails sent to students', email: true, push: true },
    reminders: { label: 'Project reminders sent to students', email: false, push: true },
    test: { label: 'Test notifications', email: false, push: true }
};

const portalUrl = () => process.env.PORTAL_URL || 'https://portal.clmits.com';
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clip = (s, n) => {
    const t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

let webpush = null;
function getWebPush() {
    if (webpush !== null) return webpush || null;
    const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY } = process.env;
    if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) { webpush = false; return null; }
    webpush = require('web-push');
    const subject = process.env.VAPID_SUBJECT || `mailto:${process.env.SMTP_USER || 'admin@clmits.com'}`;
    webpush.setVapidDetails(subject, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
    return webpush;
}

function emailHtml({ title, body, link }) {
    const url = link ? `${portalUrl()}${link}` : `${portalUrl()}/admin/notifications.html`;
    return `<meta charset="UTF-8">
    <div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#111;max-width:560px">
        <p style="margin:0 0 4px;font-size:12px;font-weight:bold;letter-spacing:1px;color:#0f8ec2;text-transform:uppercase">CL Magno I.T. Solutions · Admin</p>
        <p style="margin:0 0 12px;font-size:18px;font-weight:bold">${esc(title)}</p>
        ${body ? `<p style="margin:0 0 16px;white-space:pre-line">${esc(body)}</p>` : ''}
        <p><a href="${esc(url)}" style="display:inline-block;background:#050505;color:#fff;text-decoration:none;font-weight:bold;padding:10px 18px;border-radius:8px">Open in the portal</a></p>
        <p style="font-size:12px;color:#777">Change which emails you get: ${esc(portalUrl())}/admin/notifications.html</p>
    </div>`;
}

async function pushTo(sql, userId, payload) {
    const wp = getWebPush();
    if (!wp) return 0;
    const subs = await sql`select id, endpoint, p256dh, auth from push_subscriptions where user_id = ${userId}`;
    let sent = 0;
    await Promise.all(subs.map(async (s) => {
        try {
            await wp.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 60 * 60 * 24 });
            sent += 1;
        } catch (err) {
            // 404/410 = the browser dropped this subscription; forget it.
            if (err && (err.statusCode === 404 || err.statusCode === 410)) {
                await sql`delete from push_subscriptions where id = ${s.id}`;
            } else {
                console.error('Push failed', err && (err.statusCode || err.message));
            }
        }
    }));
    return sent;
}

// Never throws: a notification problem must not break signup, checkout, etc.
// onlyUserId: send to one admin only (used by "Send test").
async function notifyAdmins(sql, { kind, title, body, link }, { onlyUserId } = {}) {
    const def = KINDS[kind] || { email: false, push: true };
    const result = { saved: false, pushed: 0, emailed: 0 };
    try {
        title = clip(title, 140);
        body = body ? clip(body, 400) : null;
        if (kind !== 'test') {
            await sql`insert into admin_notifications (kind, title, body, link) values (${kind}, ${title}, ${body}, ${link || null})`;
            result.saved = true;
        }
        const admins = await sql`
            select u.id, u.email, p.email as pref_email, p.push as pref_push
            from users u
            left join admin_notification_prefs p on p.user_id = u.id and p.kind = ${kind}
            where u.role = 'admin'
        `;
        const url = link || '/admin/notifications.html';
        await Promise.all(admins.filter((a) => !onlyUserId || a.id === onlyUserId).map(async (a) => {
            const wantPush = a.pref_push == null ? def.push : a.pref_push;
            const wantEmail = a.pref_email == null ? def.email : a.pref_email;
            if (wantPush) {
                try {
                    const n = await pushTo(sql, a.id, { title, body: body || '', url, tag: kind });
                    result.pushed += n; // add after the await, so parallel admins don't overwrite each other
                } catch (err) { console.error('Push error', err); }
            }
            if (wantEmail && kind !== 'test') {
                try {
                    await sendMail({ to: a.email, subject: `[CLMITS admin] ${title}`, html: emailHtml({ title, body, link }) });
                    result.emailed += 1;
                } catch (err) { console.error('Admin email failed', err); }
            }
        }));
    } catch (err) {
        console.error('notifyAdmins failed', err);
    }
    return result;
}

module.exports = { notifyAdmins, KINDS, clip };
