const { getDb } = require('./_lib/db');
const { photoUrl } = require('./_lib/reviews');

// Approved student reviews for clmits.com's "What People Say" section.
// Called cross-origin from clmits.com, like public-pricing.js. Never returns
// email or private suggestions.
const ALLOWED_ORIGINS = ['https://clmits.com', 'https://www.clmits.com'];

exports.handler = async (event) => {
    const origin = (event.headers && (event.headers.origin || event.headers.Origin)) || '';
    const headers = {
        'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
        'Access-Control-Allow-Methods': 'GET, OPTIONS',
        'Content-Type': 'application/json',
        'Cache-Control': 'public, max-age=300'
    };
    if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers, body: '' };
    if (event.httpMethod !== 'GET') return { statusCode: 405, headers, body: JSON.stringify({ error: 'Method Not Allowed' }) };

    const sql = getDb();
    const rows = await sql`
        select r.id, r.full_name, r.program, r.batch, r.rating, r.comment, r.created_at, r.public_as,
               (r.user_id is not null) as verified,
               coalesce((select json_agg(p.id order by p.position) from review_photos p where p.review_id = r.id), '[]') as photo_ids
        from reviews r
        where r.status = 'approved' and r.public_as in ('name', 'anonymous')
        order by r.created_at desc
        limit 30
    `;
    // Anonymous: no name, batch, or photos -- in a small batch those identify people.
    const reviews = rows.map((r) => ({
        id: r.id,
        name: r.public_as === 'anonymous' ? 'Anonymous student' : r.full_name,
        anonymous: r.public_as === 'anonymous',
        program: r.program,
        batch: r.public_as === 'anonymous' ? null : r.batch,
        rating: r.rating,
        comment: r.comment,
        verified: r.verified,
        createdAt: r.created_at,
        photos: r.public_as === 'anonymous' ? [] : r.photo_ids.map(photoUrl)
    }));
    return { statusCode: 200, headers, body: JSON.stringify({ reviews }) };
};
