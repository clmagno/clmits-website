const { getDb } = require('./_lib/db');
const { getSessionUser } = require('./_lib/auth');
const { dueDate, normalizeUrl, gradeSummary } = require('./_lib/activities');
const { withBreaks } = require('./_lib/schedule');
const { notifyAdmins } = require('./_lib/adminNotify');

// Self-scoped, like comments.js: a student only ever sees and submits work
// for their own active cohort. Graders use admin-submissions.js.
//   GET  -> { cohort, activities (with due dates), submissions, summary }
//   POST { activityId, url, notes } -> submit or resubmit one activity
async function activeCohort(sql, userId) {
    const [row] = await sql`
        select co.id, co.course_id, co.start_date, co.schedule_type, co.duration_weeks
        from cohort_enrollments ce join cohorts co on co.id = ce.cohort_id
        where ce.user_id = ${userId} and ce.status = 'active'
        order by co.start_date desc
        limit 1
    `;
    if (row) await withBreaks(sql, row);
    return row || null;
}

exports.handler = async (event) => {
    const sessionUser = getSessionUser(event);
    if (!sessionUser) {
        return { statusCode: 401, body: JSON.stringify({ error: 'Not signed in.' }) };
    }

    const sql = getDb();
    const cohort = await activeCohort(sql, sessionUser.id);
    if (!cohort) {
        return { statusCode: 404, body: JSON.stringify({ error: 'You’re not enrolled in a live cohort.' }) };
    }

    if (event.httpMethod === 'GET') {
        const activities = await sql`
            select id, position, title, description, week, max_points
            from activities where course_id = ${cohort.course_id}
            order by position
        `;
        const submissions = await sql`
            select id, activity_id, url, notes, status, score, feedback, submitted_at, graded_at
            from submissions
            where user_id = ${sessionUser.id} and cohort_id = ${cohort.id}
        `;
        return {
            statusCode: 200,
            headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store, private' },
            body: JSON.stringify({
                activities: activities.map((a) => ({ ...a, due_date: dueDate(cohort, a.week) })),
                submissions,
                summary: gradeSummary(activities, submissions)
            })
        };
    }

    if (event.httpMethod === 'POST') {
        let body;
        try {
            body = JSON.parse(event.body || '{}');
        } catch (err) {
            return { statusCode: 400, body: JSON.stringify({ error: 'Invalid request body' }) };
        }

        const activityId = String(body.activityId || '').trim();
        const { url, error } = normalizeUrl(body.url);
        if (error) return { statusCode: 400, body: JSON.stringify({ error }) };
        const notes = body.notes ? String(body.notes).trim().slice(0, 2000) : null;

        // The activity must belong to this student's own course.
        const [activity] = await sql`
            select id, title from activities where id = ${activityId} and course_id = ${cohort.course_id}
        `;
        if (!activity) {
            return { statusCode: 404, body: JSON.stringify({ error: 'Activity not found.' }) };
        }

        // Graded work is locked; returned work goes back to 'submitted' and
        // keeps the grader's feedback visible until it's re-graded.
        const [saved] = await sql`
            insert into submissions (activity_id, user_id, cohort_id, url, notes)
            values (${activityId}, ${sessionUser.id}, ${cohort.id}, ${url}, ${notes})
            on conflict (activity_id, user_id, cohort_id) do update
                set url = excluded.url, notes = excluded.notes, status = 'submitted', submitted_at = now()
                where submissions.status <> 'graded'
            returning id, activity_id, url, notes, status, score, feedback, submitted_at, graded_at
        `;
        if (!saved) {
            return { statusCode: 409, body: JSON.stringify({ error: 'This activity is already graded. Message your instructor if you need to resubmit.' }) };
        }

        const [student] = await sql`select full_name, email from users where id = ${sessionUser.id}`;
        await notifyAdmins(sql, {
            kind: 'submission',
            title: `Submission to grade: ${(student && student.full_name) || sessionUser.email}`,
            body: `${activity.title}\n${url}${notes ? `\n${notes}` : ''}`,
            link: '/admin/grades.html'
        });

        return {
            statusCode: 200,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ok: true, submission: saved })
        };
    }

    return { statusCode: 405, body: 'Method Not Allowed' };
};
