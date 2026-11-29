const { getDb } = require('./_lib/db');
const { getSessionUser } = require('./_lib/auth');
const { requireRole } = require('./_lib/roles');
const { photoUrl } = require('./_lib/reviews');

// Admin-only review moderation (admin/reviews.html).
//   GET                         -> { reviews } (all statuses, with private suggestions)
//   PATCH { id, status }        -> approve / reject / back to pending
//   DELETE ?id=...
const json = (statusCode, data) => ({ statusCode, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store, private' }, body: JSON.stringify(data) });

exports.handler = async (event) => {
    const auth = await requireRole(getSessionUser(event), ['admin']);
    if (!auth.ok) return json(auth.statusCode, { error: auth.error });

    const sql = getDb();
    const qs = event.queryStringParameters || {};

    if (event.httpMethod === 'GET') {
        const rows = await sql`
            select r.id, r.full_name, r.email, r.program, r.batch, r.rating, r.comment, r.suggestions,
                   r.consent_public, r.status, r.created_at, r.reviewed_at, (r.user_id is not null) as verified,
                   coalesce((select json_agg(p.id order by p.position) from review_photos p where p.review_id = r.id), '[]') as photo_ids
            from reviews r
            order by (r.status = 'pending') desc, r.created_at desc
            limit 300
        `;
        return json(200, { reviews: rows.map((r) => ({ ...r, photos: r.photo_ids.map(photoUrl) })) });
    }

    if (event.httpMethod === 'DELETE') {
        await sql`delete from reviews where id = ${qs.id || null}`;
        return json(200, { ok: true });
    }

    if (event.httpMethod === 'PATCH') {
        let body;
        try {
            body = JSON.parse(event.body || '{}');
        } catch (err) {
            return json(400, { error: 'Invalid request body' });
        }
        const status = String(body.status || '');
        if (!['approved', 'rejected', 'pending'].includes(status)) return json(400, { error: 'Unknown status.' });
        const [row] = await sql`
            update reviews set status = ${status}, reviewed_at = now()
            where id = ${String(body.id || '')}
            returning id, status, consent_public
        `;
        if (!row) return json(404, { error: 'Review not found.' });
        return json(200, { ok: true, review: row });
    }

    return json(405, { error: 'Method Not Allowed' });
};
