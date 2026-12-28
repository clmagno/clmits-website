const { getDb } = require('./_lib/db');
const { getSessionUser } = require('./_lib/auth');
const { courseAccess } = require('./_lib/moduleAccess');
const { normalizeUrl } = require('./_lib/activities');
const { notifyAdmins, clip } = require('./_lib/adminNotify');
const { isUuid } = require('./_lib/facilitators');

const json = (statusCode, data) => ({ statusCode, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store, private' }, body: JSON.stringify(data) });
const MAX_RESPONSE = 20000;

// Workplace assignments of a self-paced course (migration 037): activities
// tied to a module, with course-level submissions (cohort_id null).
// Self-scoped: a learner only ever sees and submits their own work.
// Coaches review with admin-course-assignments.js.
//   GET  ?slug                                  -> { assignments: [{ ..., submission, history }] }
//   POST { slug, activityId, response?, url?, notes? } -> submit or resubmit
exports.handler = async (event) => {
    const sessionUser = getSessionUser(event);
    if (!sessionUser) return json(401, { error: 'Not signed in.' });

    let body = {};
    if (event.httpMethod === 'POST') {
        try { body = JSON.parse(event.body || '{}'); } catch (err) { return json(400, { error: 'Invalid request body' }); }
    } else if (event.httpMethod !== 'GET') {
        return json(405, { error: 'Method Not Allowed' });
    }

    const slug = String((event.queryStringParameters || {}).slug || body.slug || '');
    const sql = getDb();
    const [course] = await sql`select id, slug, title, requires_subscription, is_private from courses where slug = ${slug}`;
    if (!course) return json(404, { error: 'Course not found.' });
    const access = await courseAccess(sql, sessionUser, course);
    if (!access.enrolled) return json(course.is_private ? 404 : 403, { error: course.is_private ? 'Course not found.' : 'Subscribe to submit assignments.' });

    if (event.httpMethod === 'GET') {
        const activities = await sql`
            select a.id, a.module_id, m.position as module_position, a.title, a.description, a.instructions, a.rubric, a.max_points
            from activities a join modules m on m.id = a.module_id
            where a.course_id = ${course.id}
            order by m.position, a.position
        `;
        const subs = await sql`
            select s.id, s.activity_id, s.response, s.url, s.notes, s.status, s.score, s.feedback, s.submitted_at, s.graded_at,
                   g.full_name as reviewer_name
            from submissions s join activities a on a.id = s.activity_id
            left join users g on g.id = s.graded_by
            where s.user_id = ${sessionUser.id} and s.cohort_id is null and a.course_id = ${course.id}
        `;
        const events = subs.length ? await sql`
            select e.submission_id, e.kind, e.feedback, e.score, e.created_at, u.full_name as actor_name
            from submission_events e
            join submissions s on s.id = e.submission_id
            join activities a on a.id = s.activity_id
            left join users u on u.id = e.actor_id
            where s.user_id = ${sessionUser.id} and s.cohort_id is null and a.course_id = ${course.id}
            order by e.created_at
        ` : [];
        const byActivity = new Map(subs.map((s) => [s.activity_id, s]));
        return json(200, {
            assignments: activities.map((a) => {
                const s = byActivity.get(a.id) || null;
                return {
                    ...a,
                    submission: s,
                    history: s ? events.filter((e) => e.submission_id === s.id) : []
                };
            })
        });
    }

    // POST: submit or resubmit.
    if (!isUuid(body.activityId)) return json(400, { error: 'Missing activityId.' });
    const [activity] = await sql`
        select a.id, a.title, m.position as module_position
        from activities a join modules m on m.id = a.module_id
        where a.id = ${body.activityId} and a.course_id = ${course.id}
    `;
    if (!activity) return json(404, { error: 'Assignment not found.' });

    const response = String(body.response || '').trim().slice(0, MAX_RESPONSE) || null;
    let url = null;
    if (String(body.url || '').trim()) {
        const r = normalizeUrl(body.url);
        if (r.error) return json(400, { error: r.error });
        url = r.url;
    }
    if (!response && !url) return json(400, { error: 'Write your answer, or paste a link to your document (or both).' });
    const notes = String(body.notes || '').trim().slice(0, 2000) || null;

    const [existing] = await sql`
        select id, status from submissions where activity_id = ${activity.id} and user_id = ${sessionUser.id} and cohort_id is null
    `;
    if (existing && existing.status === 'graded') {
        return json(409, { error: 'This assignment was already accepted. Ask your coach if you need to change it.' });
    }

    let saved;
    if (existing) {
        // Returned work goes back to 'submitted'; the coach's last feedback
        // stays visible until the next review (and in the history).
        [saved] = await sql`
            update submissions
            set response = ${response}, url = ${url}, notes = ${notes}, status = 'submitted',
                submitted_at = now(), updated_at = now()
            where id = ${existing.id}
            returning id, activity_id, response, url, notes, status, score, feedback, submitted_at, graded_at
        `;
    } else {
        [saved] = await sql`
            insert into submissions (activity_id, user_id, cohort_id, response, url, notes)
            values (${activity.id}, ${sessionUser.id}, null, ${response}, ${url}, ${notes})
            returning id, activity_id, response, url, notes, status, score, feedback, submitted_at, graded_at
        `;
    }
    await sql`
        insert into submission_events (submission_id, actor_id, kind, response, url)
        values (${saved.id}, ${sessionUser.id}, 'submitted', ${response}, ${url})
    `;

    const [me] = await sql`select full_name, email from users where id = ${sessionUser.id}`;
    try {
        await notifyAdmins(sql, {
            kind: 'submission',
            title: `${existing ? 'Resubmitted' : 'New'} assignment: Module ${activity.module_position}`,
            body: `${clip((me && (me.full_name || me.email)) || 'A learner', 80)} · ${clip(course.title, 80)}\n${clip(activity.title, 140)}`,
            link: `/admin/course.html?slug=${encodeURIComponent(course.slug)}#assignments`
        });
    } catch (err) {
        console.error('assignment notify failed', err);
    }

    return json(200, { submission: saved });
};
