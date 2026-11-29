const { getDb } = require('./_lib/db');
const { getSessionUser } = require('./_lib/auth');
const { requireRole } = require('./_lib/roles');

// Curriculum-level activity editing on admin/course.html (admin or
// instructor, like the rest of course content -- no student data here).
//   GET    ?courseId=...                         -> { activities }
//   POST   { courseId, title, description, week, maxPoints, skills }
//   PUT    { id, title, description, week, maxPoints, skills }
//   DELETE ?id=...   (also deletes its submissions -- the page confirms first)
function parseFields(body) {
    const title = String(body.title || '').trim().slice(0, 200);
    const description = body.description ? String(body.description).trim().slice(0, 5000) : null;
    const week = body.week === '' || body.week == null ? null : Number(body.week);
    const maxPoints = body.maxPoints === '' || body.maxPoints == null ? 100 : Number(body.maxPoints);
    const skills = (Array.isArray(body.skills) ? body.skills : String(body.skills || '').split(','))
        .map((s) => String(s).trim()).filter(Boolean).slice(0, 20);

    if (!title) return { error: 'Title is required.' };
    if (week !== null && (!Number.isInteger(week) || week < 1 || week > 52)) return { error: 'Week must be a whole number from 1 to 52, or blank.' };
    if (!Number.isInteger(maxPoints) || maxPoints < 1 || maxPoints > 1000) return { error: 'Max points must be a whole number from 1 to 1000.' };
    return { fields: { title, description, week, maxPoints, skills } };
}

const json = (statusCode, data) => ({ statusCode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });

exports.handler = async (event) => {
    const sessionUser = getSessionUser(event);
    const auth = await requireRole(sessionUser, ['admin', 'instructor']);
    if (!auth.ok) return json(auth.statusCode, { error: auth.error });

    const sql = getDb();
    const qs = event.queryStringParameters || {};

    if (event.httpMethod === 'GET') {
        if (!qs.courseId) return json(400, { error: 'Missing courseId.' });
        const activities = await sql`
            select a.id, a.position, a.title, a.description, a.week, a.max_points, a.skills,
                   (select count(*)::int from submissions s where s.activity_id = a.id) as submission_count
            from activities a where a.course_id = ${qs.courseId}
            order by a.position
        `;
        return json(200, { activities });
    }

    if (event.httpMethod === 'DELETE') {
        if (!qs.id) return json(400, { error: 'Missing id.' });
        await sql`delete from activities where id = ${qs.id}`;
        return json(200, { ok: true });
    }

    let body;
    try {
        body = JSON.parse(event.body || '{}');
    } catch (err) {
        return json(400, { error: 'Invalid request body' });
    }
    const { fields, error } = parseFields(body);
    if (error) return json(400, { error });

    if (event.httpMethod === 'POST') {
        const courseId = String(body.courseId || '').trim();
        const [course] = await sql`select id from courses where id = ${courseId}`;
        if (!course) return json(404, { error: 'Course not found.' });
        const [row] = await sql`
            insert into activities (course_id, position, title, description, week, max_points, skills)
            values (${courseId},
                    (select coalesce(max(position), 0) + 1 from activities where course_id = ${courseId}),
                    ${fields.title}, ${fields.description}, ${fields.week}, ${fields.maxPoints}, ${fields.skills})
            returning id
        `;
        return json(201, { id: row.id });
    }

    if (event.httpMethod === 'PUT') {
        const id = String(body.id || '').trim();
        const [row] = await sql`
            update activities
            set title = ${fields.title}, description = ${fields.description}, week = ${fields.week},
                max_points = ${fields.maxPoints}, skills = ${fields.skills}
            where id = ${id}
            returning id
        `;
        if (!row) return json(404, { error: 'Activity not found.' });
        return json(200, { ok: true });
    }

    return json(405, { error: 'Method Not Allowed' });
};
