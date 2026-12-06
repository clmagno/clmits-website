const { getDb } = require('./_lib/db');
const { getSessionUser } = require('./_lib/auth');
const { PROGRAMS, MAX_PHOTOS, parsePhoto } = require('./_lib/reviews');
const { notifyAdmins } = require('./_lib/adminNotify');

// Public review form (review.html). Works with or without a login:
//   - from a link on Messenger: anyone can submit; program/batch typed in
//   - signed in with an active cohort: program/batch come from the cohort,
//     the review is linked to the student (verified), one per cohort
// Every review starts 'pending' until an admin approves it.
//   GET  -> { programs, prefill?, existing? }
//   POST { fullName, email, program, batch, rating, comment, suggestions,
//          publicAs: 'name'|'anonymous'|'private', photos: [dataUrl], website (honeypot), elapsedMs }
const MIN_FORM_MS = 4000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const json = (statusCode, data) => ({ statusCode, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store, private' }, body: JSON.stringify(data) });

async function enrolledCohort(sql, userId) {
    const [row] = await sql`
        select co.id, co.name, c.title as course_title, u.full_name, u.email
        from cohort_enrollments ce
        join cohorts co on co.id = ce.cohort_id
        join courses c on c.id = co.course_id
        join users u on u.id = ce.user_id
        where ce.user_id = ${userId} and ce.status = 'active'
        order by co.start_date desc
        limit 1
    `;
    return row || null;
}

exports.handler = async (event) => {
    const sql = getDb();
    const sessionUser = getSessionUser(event);
    const cohort = sessionUser ? await enrolledCohort(sql, sessionUser.id) : null;

    if (event.httpMethod === 'GET') {
        let existing = null;
        if (cohort) {
            [existing] = await sql`
                select rating, comment, status, created_at from reviews
                where user_id = ${sessionUser.id} and cohort_id = ${cohort.id}
            `;
        }
        return json(200, {
            programs: PROGRAMS,
            prefill: cohort ? { fullName: cohort.full_name, email: cohort.email, program: cohort.course_title, batch: cohort.name } : null,
            existing: existing || null
        });
    }

    if (event.httpMethod !== 'POST') return json(405, { error: 'Method Not Allowed' });

    let body;
    try {
        body = JSON.parse(event.body || '{}');
    } catch (err) {
        return json(400, { error: 'Invalid request.' });
    }

    // Bot checks, same as signup: honeypot + minimum time on the form.
    if (String(body.website || '').trim() || !(Number(body.elapsedMs) >= MIN_FORM_MS)) {
        console.log('Review rejected by bot check');
        return json(400, { error: 'Please take a moment to fill in the form, then try again.' });
    }

    const fullName = String(body.fullName || '').trim().slice(0, 120);
    const email = String(body.email || '').trim().toLowerCase().slice(0, 200) || null;
    const rating = Number(body.rating);
    const comment = String(body.comment || '').trim().slice(0, 3000);
    const suggestions = String(body.suggestions || '').trim().slice(0, 3000) || null;
    // A signed-in student's program/batch come from their cohort, not the form.
    const program = cohort ? cohort.course_title : String(body.program || '').trim();
    const batch = cohort ? cohort.name : (String(body.batch || '').trim().slice(0, 120) || null);

    if (!fullName) return json(400, { error: 'Please enter your name.' });
    if (email && !EMAIL_RE.test(email)) return json(400, { error: 'That email address doesn’t look right.' });
    if (!cohort && !PROGRAMS.includes(program)) return json(400, { error: 'Please pick the program you took.' });
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) return json(400, { error: 'Please choose a star rating.' });
    // Older form versions sent a consentPublic checkbox instead.
    const publicAs = ['name', 'anonymous', 'private'].includes(body.publicAs)
        ? body.publicAs : (body.consentPublic ? 'name' : 'private');
    if (comment.length < 10) return json(400, { error: 'Please write a few words about your experience.' });

    const rawPhotos = Array.isArray(body.photos) ? body.photos : [];
    if (rawPhotos.length > MAX_PHOTOS) return json(400, { error: `You can attach up to ${MAX_PHOTOS} photos.` });
    const photos = [];
    for (const p of rawPhotos) {
        const parsed = parsePhoto(p);
        if (parsed.error) return json(400, { error: parsed.error });
        photos.push(parsed);
    }

    if (cohort) {
        const [already] = await sql`select id from reviews where user_id = ${sessionUser.id} and cohort_id = ${cohort.id}`;
        if (already) return json(409, { error: 'You’ve already reviewed this batch — thank you!' });
    }

    const [review] = await sql`
        insert into reviews (full_name, email, program, batch, rating, comment, suggestions, consent_public, public_as, user_id, cohort_id)
        values (${fullName}, ${email}, ${program}, ${batch}, ${rating}, ${comment}, ${suggestions},
                ${publicAs !== 'private'}, ${publicAs}, ${cohort ? sessionUser.id : null}, ${cohort ? cohort.id : null})
        returning id
    `;
    for (let i = 0; i < photos.length; i++) {
        await sql`
            insert into review_photos (review_id, position, content_type, data_base64)
            values (${review.id}, ${i + 1}, ${photos[i].contentType}, ${photos[i].base64})
        `;
    }

    await notifyAdmins(sql, {
        kind: 'review',
        title: `Review to approve: ${fullName} · ${'★'.repeat(rating)}`,
        body: `${program}${batch ? ` (${batch})` : ''}${photos.length ? ` · ${photos.length} photo${photos.length > 1 ? 's' : ''}` : ''}\n“${comment}”`,
        link: '/admin/reviews.html'
    });

    return json(201, { ok: true });
};
