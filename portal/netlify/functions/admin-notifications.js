const { getDb } = require('./_lib/db');
const { getSessionUser } = require('./_lib/auth');
const { requireRole } = require('./_lib/roles');
const { notifyAdmins, KINDS } = require('./_lib/adminNotify');

const json = (statusCode, data) => ({ statusCode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });

// GET  ?count=1          -> { unread }                       (the bell polls this)
// GET                    -> feed + unread + settings + push key
// POST {action:'seen'}   -> mark everything read (for me)
// POST {action:'prefs', prefs:{kind:{email,push}}}
// POST {action:'subscribe', subscription}, {action:'unsubscribe', endpoint}
// POST {action:'test'}   -> push a test notification to my devices
exports.handler = async (event) => {
    const sessionUser = getSessionUser(event);
    const auth = await requireRole(sessionUser, ['admin']);
    if (!auth.ok) return json(auth.statusCode, { error: auth.error });
    const sql = getDb();
    const me = sessionUser.id;

    const [seen] = await sql`select last_seen_at from admin_notification_seen where user_id = ${me}`;
    const lastSeen = seen ? seen.last_seen_at : new Date(0);

    if (event.httpMethod === 'GET') {
        const q = event.queryStringParameters || {};
        const [{ unread }] = await sql`select count(*)::int as unread from admin_notifications where created_at > ${lastSeen}`;
        const [{ pending: pendingResets }] = await sql`select count(*)::int as pending from password_reset_requests where status = 'pending'`;
        if (q.count) return json(200, { unread, pendingResets });

        const notifications = await sql`
            select id, kind, title, body, link, created_at, (created_at > ${lastSeen}) as unread
            from admin_notifications order by created_at desc limit 100
        `;
        const prefRows = await sql`select kind, email, push from admin_notification_prefs where user_id = ${me}`;
        const prefs = Object.entries(KINDS).filter(([k]) => k !== 'test').map(([kind, d]) => {
            const row = prefRows.find((r) => r.kind === kind);
            return { kind, label: d.label, email: row ? row.email : d.email, push: row ? row.push : d.push };
        });
        const [{ devices }] = await sql`select count(*)::int as devices from push_subscriptions where user_id = ${me}`;
        return json(200, {
            unread, pendingResets, notifications, prefs, devices,
            vapidPublicKey: process.env.VAPID_PUBLIC_KEY || null
        });
    }

    if (event.httpMethod !== 'POST') return json(405, { error: 'Method Not Allowed' });
    let body;
    try { body = JSON.parse(event.body || '{}'); } catch (err) { return json(400, { error: 'Invalid request body' }); }

    if (body.action === 'seen') {
        await sql`
            insert into admin_notification_seen (user_id, last_seen_at) values (${me}, now())
            on conflict (user_id) do update set last_seen_at = now()
        `;
        return json(200, { ok: true });
    }

    if (body.action === 'prefs') {
        const prefs = body.prefs && typeof body.prefs === 'object' ? body.prefs : {};
        for (const [kind, p] of Object.entries(prefs)) {
            if (!KINDS[kind] || kind === 'test') continue;
            await sql`
                insert into admin_notification_prefs (user_id, kind, email, push)
                values (${me}, ${kind}, ${Boolean(p.email)}, ${Boolean(p.push)})
                on conflict (user_id, kind) do update set email = excluded.email, push = excluded.push
            `;
        }
        return json(200, { ok: true });
    }

    if (body.action === 'subscribe') {
        const s = body.subscription || {};
        const endpoint = String(s.endpoint || '');
        const keys = s.keys || {};
        if (!/^https:\/\//.test(endpoint) || !keys.p256dh || !keys.auth) return json(400, { error: 'Invalid push subscription.' });
        const ua = String((event.headers && (event.headers['user-agent'] || event.headers['User-Agent'])) || '').slice(0, 300);
        await sql`
            insert into push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
            values (${me}, ${endpoint}, ${String(keys.p256dh)}, ${String(keys.auth)}, ${ua})
            on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, user_agent = excluded.user_agent
        `;
        return json(200, { ok: true });
    }

    if (body.action === 'unsubscribe') {
        await sql`delete from push_subscriptions where user_id = ${me} and endpoint = ${String(body.endpoint || '')}`;
        return json(200, { ok: true });
    }

    if (body.action === 'test') {
        if (!process.env.VAPID_PUBLIC_KEY) return json(400, { error: 'Push is not configured on the server yet (VAPID keys missing).' });
        const r = await notifyAdmins(sql, { kind: 'test', title: 'Test notification 🔔', body: 'Push notifications work on this device.', link: '/admin/notifications.html' }, { onlyUserId: me });
        return json(200, { ok: true, pushed: r.pushed });
    }

    return json(400, { error: 'Unknown action.' });
};
