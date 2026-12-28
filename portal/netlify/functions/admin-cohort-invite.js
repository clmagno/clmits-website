const bcrypt = require('bcryptjs');
const { getDb } = require('./_lib/db');
const { getSessionUser } = require('./_lib/auth');
const { requireRole } = require('./_lib/roles');
const { generateTempPassword } = require('./_lib/tempPassword');
const { portalAccessEmail } = require('./_lib/emailTemplates');
const { sendMail } = require('./_lib/email');
const { withBreaks, buildSchedule, manilaInstant, weekEndsAt } = require('./_lib/schedule');
const { isUuid } = require('./_lib/facilitators');

const json = (statusCode, data) => ({ statusCode, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store, private' }, body: JSON.stringify(data) });

// Admin-only. "Your portal is ready" email for a cohort that's already running
// (portalAccessEmail), with fresh login details for each student.
//   POST { cohortId, dryRun: true }  -> { recipients, sample: { subject, html } }  (nothing changes)
//   POST { cohortId }                -> resets each recipient's temporary password and emails it
// Recipients: active students on the roster who have never signed in, so a
// student already using the portal never gets their password reset.
exports.handler = async (event) => {
    if (event.httpMethod !== 'POST') return json(405, { error: 'Method Not Allowed' });
    const auth = await requireRole(getSessionUser(event), ['admin']);
    if (!auth.ok) return json(auth.statusCode, { error: auth.error });
    let body;
    try { body = JSON.parse(event.body || '{}'); } catch (err) { return json(400, { error: 'Invalid request body' }); }
    if (!isUuid(body.cohortId)) return json(400, { error: 'Missing cohortId.' });

    const sql = getDb();
    const portalUrl = process.env.PORTAL_URL || 'https://portal.clmits.com';
    const [cohort] = await sql`
        select co.id, co.name, co.schedule_type, co.start_date, co.duration_weeks, co.meet_link, co.completed_on, c.title as course_title
        from cohorts co join courses c on c.id = co.course_id where co.id = ${body.cohortId}
    `;
    if (!cohort) return json(404, { error: 'Cohort not found.' });
    await withBreaks(sql, cohort);

    const now = new Date();
    const s = buildSchedule(cohort);
    const remaining = cohort.completed_on ? [] : s.classes
        .filter((c) => manilaInstant(c.ymd, s.pattern.end) > now)
        .map((c) => ({ date: c.ymd, week: c.week }));
    let openThroughWeek = 0;
    for (let w = 1; w <= cohort.duration_weeks; w++) if (weekEndsAt(cohort, w) <= now) openThroughWeek = w;
    const [{ n: recordings }] = await sql`select count(*)::int as n from cohort_materials where cohort_id = ${cohort.id} and kind = 'recording'`;

    const recipients = await sql`
        select u.id, u.email, u.full_name
        from cohort_enrollments ce join users u on u.id = ce.user_id
        where ce.cohort_id = ${cohort.id} and ce.status = 'active' and u.role = 'student'
          and u.deactivated_at is null and u.last_seen_at is null
        order by u.email
    `;
    const build = (u, tempPassword) => portalAccessEmail({
        fullName: u.full_name, email: u.email, tempPassword,
        courseTitle: cohort.course_title, cohortName: cohort.name, scheduleType: cohort.schedule_type,
        meetLink: cohort.meet_link, openThroughWeek, remaining, catchup: cohort.catchup,
        hasRecordings: recordings > 0, portalUrl
    });

    if (body.dryRun) {
        return json(200, {
            recipients: recipients.map((u) => ({ email: u.email, name: u.full_name })),
            sample: recipients.length ? build(recipients[0], '(generated for each student)') : null,
            details: { remaining, openThroughWeek, catchup: cohort.catchup, recordings }
        });
    }

    const results = [];
    for (const u of recipients) {
        const tempPassword = generateTempPassword();
        try {
            await sql`update users set password_hash = ${await bcrypt.hash(tempPassword, 10)}, must_change_password = true where id = ${u.id}`;
            const { subject, html } = build(u, tempPassword);
            await sendMail({ to: u.email, subject, html });
            results.push({ email: u.email, sent: true });
        } catch (err) {
            results.push({ email: u.email, sent: false, error: err.message });
        }
    }
    return json(200, { results, sent: results.filter((r) => r.sent).length, of: results.length });
};
