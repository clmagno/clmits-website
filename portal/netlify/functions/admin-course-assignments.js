const { getDb } = require('./_lib/db');
const { getSessionUser } = require('./_lib/auth');
const { requireRole } = require('./_lib/roles');
const { isUuid } = require('./_lib/facilitators');

const json = (statusCode, data) => ({ statusCode, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store, private' }, body: JSON.stringify(data) });

// Coaches (admins and facilitators) review workplace assignments of a
// self-paced course (course-level submissions, migration 037).
//   GET  ?slug                                             -> { course, activities, submissions }
//   POST { slug, submissionId, action: 'accept'|'return', feedback, score? }
//        accept = status 'graded' (locked); return = back to the learner for revision.
//        Feedback is required when returning.
exports.handler = async (event) => {
    const sessionUser = getSessionUser(event);
    const auth = await requireRole(sessionUser, ['admin', 'instructor']);
    if (!auth.ok) return json(auth.statusCode, { error: auth.error });

    let body = {};
    if (event.httpMethod === 'POST') {
        try { body = JSON.parse(event.body || '{}'); } catch (err) { return json(400, { error: 'Invalid request body' }); }
    } else if (event.httpMethod !== 'GET') {
        return json(405, { error: 'Method Not Allowed' });
    }

    const sql = getDb();
    const slug = String((event.queryStringParameters || {}).slug || body.slug || '');
    const [course] = await sql`select id, slug, title from courses where slug = ${slug}`;
    if (!course) return json(404, { error: 'Course not found.' });

    const loadSubmissions = () => sql`
        select s.id, s.activity_id, s.user_id, s.response, s.url, s.notes, s.status, s.score, s.feedback,
               s.submitted_at, s.graded_at, u.full_name, u.email, g.full_name as reviewer_name,
               (select count(*)::int from submission_events e where e.submission_id = s.id and e.kind = 'returned') as times_returned
        from submissions s
        join activities a on a.id = s.activity_id
        join users u on u.id = s.user_id
        left join users g on g.id = s.graded_by
        where a.course_id = ${course.id} and s.cohort_id is null
        order by case s.status when 'submitted' then 0 when 'returned' then 1 else 2 end, s.submitted_at
    `;

    if (event.httpMethod === 'GET') {
        const activities = await sql`
            select a.id, a.title, a.max_points, a.rubric, m.position as module_position
            from activities a join modules m on m.id = a.module_id
            where a.course_id = ${course.id}
            order by m.position, a.position
        `;
        return json(200, { course, activities, submissions: await loadSubmissions() });
    }

    if (!isUuid(body.submissionId)) return json(400, { error: 'Missing submissionId.' });
    const action = body.action;
    if (action !== 'accept' && action !== 'return') return json(400, { error: 'Unknown action.' });
    const feedback = String(body.feedback || '').trim().slice(0, 5000) || null;
    if (action === 'return' && !feedback) return json(400, { error: 'Say what to revise when returning an assignment.' });

    const [sub] = await sql`
        select s.id, s.status, a.max_points
        from submissions s join activities a on a.id = s.activity_id
        where s.id = ${body.submissionId} and a.course_id = ${course.id} and s.cohort_id is null
    `;
    if (!sub) return json(404, { error: 'Submission not found.' });

    let score = null;
    if (body.score !== undefined && body.score !== null && String(body.score).trim() !== '') {
        score = Number(body.score);
        if (!Number.isInteger(score) || score < 0 || score > sub.max_points) {
            return json(400, { error: `Score must be a whole number from 0 to ${sub.max_points}.` });
        }
    }

    const status = action === 'accept' ? 'graded' : 'returned';
    await sql`
        update submissions
        set status = ${status}, feedback = ${feedback}, score = ${action === 'accept' ? score : null},
            graded_at = now(), graded_by = ${sessionUser.id}, updated_at = now()
        where id = ${sub.id}
    `;
    await sql`
        insert into submission_events (submission_id, actor_id, kind, feedback, score)
        values (${sub.id}, ${sessionUser.id}, ${action === 'accept' ? 'accepted' : 'returned'}, ${feedback}, ${action === 'accept' ? score : null})
    `;
    return json(200, { ok: true, submissions: await loadSubmissions() });
};
