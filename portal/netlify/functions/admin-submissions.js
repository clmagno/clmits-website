const { getDb } = require('./_lib/db');
const { getSessionUser } = require('./_lib/auth');
const { requireRole } = require('./_lib/roles');
const { cohortAllowed } = require('./_lib/facilitators');
const { dueDate, gradeSummary } = require('./_lib/activities');
const { withBreaks } = require('./_lib/schedule');
const { submissionReviewedEmail } = require('./_lib/emailTemplates');
const { sendMail } = require('./_lib/email');
const { toDateString } = require('./_lib/dates');

// Admins, and facilitators of THIS cohort only (a grade sheet shows every
// student's name, email and work). admin/grades.html and facilitator.html.
//   GET ?cohortId=...  -> { cohort, activities, students (with summary), submissions }
//   POST { submissionId, action: 'grade', score, feedback }
//   POST { submissionId, action: 'return', feedback }  -- send back for revision
// Either POST emails the student (best-effort; the grade saves regardless).
exports.handler = async (event) => {
    const sessionUser = getSessionUser(event);
    const auth = await requireRole(sessionUser, ['admin', 'instructor']);
    if (!auth.ok) {
        return { statusCode: auth.statusCode, body: JSON.stringify({ error: auth.error }) };
    }

    const sql = getDb();

    if (event.httpMethod === 'GET') {
        const cohortId = (event.queryStringParameters || {}).cohortId;
        if (!cohortId) {
            return { statusCode: 400, body: JSON.stringify({ error: 'Missing cohortId.' }) };
        }
        const allowed = await cohortAllowed(sql, auth, sessionUser, cohortId);
        if (!allowed.ok) return { statusCode: allowed.statusCode, body: JSON.stringify({ error: allowed.error }) };
        const [cohort] = await sql`
            select co.id, co.name, co.start_date, co.schedule_type, co.duration_weeks, co.course_id, c.title as course_title
            from cohorts co join courses c on c.id = co.course_id
            where co.id = ${cohortId}
        `;
        if (!cohort) {
            return { statusCode: 404, body: JSON.stringify({ error: 'Cohort not found.' }) };
        }
        await withBreaks(sql, cohort);

        const activities = await sql`
            select id, position, title, description, week, max_points, skills
            from activities where course_id = ${cohort.course_id}
            order by position
        `;
        const roster = await sql`
            select u.id, u.full_name, u.email
            from cohort_enrollments ce join users u on u.id = ce.user_id
            where ce.cohort_id = ${cohortId} and ce.status = 'active'
            order by u.full_name nulls last, u.email
        `;
        const submissions = await sql`
            select id, activity_id, user_id, url, notes, status, score, feedback, submitted_at, graded_at
            from submissions where cohort_id = ${cohortId}
        `;

        const students = roster.map((u) => ({
            ...u,
            summary: gradeSummary(activities, submissions.filter((s) => s.user_id === u.id))
        }));

        return {
            statusCode: 200,
            headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store, private' },
            body: JSON.stringify({
                cohort: { id: cohort.id, name: cohort.name, courseTitle: cohort.course_title, startDate: toDateString(cohort.start_date) },
                activities: activities.map((a) => ({ ...a, due_date: dueDate(cohort, a.week) })),
                students,
                submissions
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

        const submissionId = String(body.submissionId || '').trim();
        const action = String(body.action || '');
        const feedback = body.feedback ? String(body.feedback).trim().slice(0, 5000) : null;

        const [sub] = await sql`
            select s.id, s.cohort_id, a.title as activity_title, a.max_points, u.full_name, u.email
            from submissions s
            join activities a on a.id = s.activity_id
            join users u on u.id = s.user_id
            where s.id = ${submissionId}
        `;
        if (!sub) {
            return { statusCode: 404, body: JSON.stringify({ error: 'Submission not found.' }) };
        }
        const allowedPost = await cohortAllowed(sql, auth, sessionUser, sub.cohort_id);
        if (!allowedPost.ok) return { statusCode: allowedPost.statusCode, body: JSON.stringify({ error: allowedPost.error }) };

        let updated;
        if (action === 'grade') {
            const score = Number(body.score);
            if (!Number.isInteger(score) || score < 0 || score > sub.max_points) {
                return { statusCode: 400, body: JSON.stringify({ error: `Score must be a whole number from 0 to ${sub.max_points}.` }) };
            }
            [updated] = await sql`
                update submissions
                set status = 'graded', score = ${score}, feedback = ${feedback}, graded_at = now(), graded_by = ${sessionUser.id}
                where id = ${submissionId}
                returning id, activity_id, user_id, url, notes, status, score, feedback, submitted_at, graded_at
            `;
        } else if (action === 'return') {
            if (!feedback) {
                return { statusCode: 400, body: JSON.stringify({ error: 'Add feedback so the student knows what to fix.' }) };
            }
            [updated] = await sql`
                update submissions
                set status = 'returned', score = null, feedback = ${feedback}, graded_at = now(), graded_by = ${sessionUser.id}
                where id = ${submissionId}
                returning id, activity_id, user_id, url, notes, status, score, feedback, submitted_at, graded_at
            `;
        } else {
            return { statusCode: 400, body: JSON.stringify({ error: 'Unknown action.' }) };
        }

        let emailSent = false;
        try {
            const { subject, html } = submissionReviewedEmail({
                fullName: sub.full_name,
                activityTitle: sub.activity_title,
                status: updated.status,
                score: updated.score,
                maxPoints: sub.max_points,
                feedback,
                portalUrl: process.env.PORTAL_URL || 'https://portal.clmits.com'
            });
            await sendMail({ to: sub.email, subject, html });
            emailSent = true;
        } catch (err) {
            console.error('Failed to send submission review email', err);
        }

        return {
            statusCode: 200,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ok: true, submission: updated, emailSent })
        };
    }

    return { statusCode: 405, body: 'Method Not Allowed' };
};
