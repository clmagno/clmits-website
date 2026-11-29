const { getDb } = require('./_lib/db');
const { getSessionUser } = require('./_lib/auth');
const { requireRole } = require('./_lib/roles');
const { scheduleUpdateEmail } = require('./_lib/emailTemplates');
const { sendMail } = require('./_lib/email');

// Admin-only. Emails a cohort's ACTIVE roster its current schedule after an
// admin changes it ("Email Schedule Update" on admin/cohorts.html). Removed
// attendees and unpaid clmits.com registrants aren't on the roster, so they
// aren't emailed. Sends one at a time and reports per-recipient results --
// one bad address shouldn't hide whether everyone else got it.
exports.handler = async (event) => {
    if (event.httpMethod !== 'POST') {
        return { statusCode: 405, body: 'Method Not Allowed' };
    }

    const sessionUser = getSessionUser(event);
    const auth = await requireRole(sessionUser, ['admin']);
    if (!auth.ok) {
        return { statusCode: auth.statusCode, body: JSON.stringify({ error: auth.error }) };
    }

    let body;
    try {
        body = JSON.parse(event.body || '{}');
    } catch (err) {
        return { statusCode: 400, body: JSON.stringify({ error: 'Invalid request body' }) };
    }

    const cohortId = String(body.cohortId || '').trim();
    const note = body.note ? String(body.note).trim().slice(0, 2000) : null;
    if (!cohortId) {
        return { statusCode: 400, body: JSON.stringify({ error: 'Missing cohortId.' }) };
    }

    const sql = getDb();
    const [cohort] = await sql`
        select co.schedule_type, co.start_date, co.duration_weeks, co.meet_link, c.title as course_title
        from cohorts co join courses c on c.id = co.course_id
        where co.id = ${cohortId}
    `;
    if (!cohort) {
        return { statusCode: 404, body: JSON.stringify({ error: 'Cohort not found.' }) };
    }

    const roster = await sql`
        select u.full_name, u.email
        from cohort_enrollments ce join users u on u.id = ce.user_id
        where ce.cohort_id = ${cohortId} and ce.status = 'active'
        order by u.full_name
    `;
    if (!roster.length) {
        return { statusCode: 400, body: JSON.stringify({ error: 'No active attendees in this cohort to email.' }) };
    }

    const portalUrl = process.env.PORTAL_URL || 'https://portal.clmits.com';
    const cohortForEmail = {
        schedule_type: cohort.schedule_type,
        start_date: cohort.start_date,
        durationWeeks: cohort.duration_weeks,
        meetLink: cohort.meet_link
    };

    const results = [];
    for (const person of roster) {
        const { subject, html } = scheduleUpdateEmail({
            fullName: person.full_name,
            courseTitle: cohort.course_title,
            cohort: cohortForEmail,
            note,
            portalUrl
        });
        try {
            await sendMail({ to: person.email, subject, html });
            results.push({ email: person.email, sent: true });
        } catch (err) {
            results.push({ email: person.email, sent: false, error: err.message });
        }
    }

    return {
        statusCode: 200,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ok: true, results })
    };
};
