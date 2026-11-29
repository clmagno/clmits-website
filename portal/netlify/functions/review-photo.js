const { getDb } = require('./_lib/db');
const { getSessionUser } = require('./_lib/auth');
const { requireRole } = require('./_lib/roles');

// Serves one review photo. Public only once its review is approved for
// publishing; admins can see photos on pending reviews too (moderation).
exports.handler = async (event) => {
    const id = (event.queryStringParameters || {}).id;
    if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return { statusCode: 400, body: 'Bad id' };

    const sql = getDb();
    const [photo] = await sql`
        select p.content_type, p.data_base64, r.status, r.public_as
        from review_photos p join reviews r on r.id = p.review_id
        where p.id = ${id}
    `;
    if (!photo) return { statusCode: 404, body: 'Not found' };

    const isPublic = photo.status === 'approved' && photo.public_as === 'name';
    if (!isPublic) {
        const auth = await requireRole(getSessionUser(event), ['admin']);
        if (!auth.ok) return { statusCode: 404, body: 'Not found' };
    }

    return {
        statusCode: 200,
        headers: {
            'Content-Type': photo.content_type,
            'Cache-Control': isPublic ? 'public, max-age=86400' : 'private, no-store'
        },
        body: photo.data_base64,
        isBase64Encoded: true
    };
};
