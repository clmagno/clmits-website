const { getDb } = require('./_lib/db');
const { getSessionUser } = require('./_lib/auth');
const { requireRole } = require('./_lib/roles');
const { cohortAllowed, isUuid } = require('./_lib/facilitators');
const { loadCohortPending, sendReminders, autoKind, DUE_SOON_DAYS, OVERDUE_EVERY_DAYS, MIN_GAP_DAYS } = require('./_lib/activityReminders');

const json = (statusCode, data) => ({ statusCode, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store, private' }, body: JSON.stringify(data) });

// Project reminders panel (admin/cohorts.html and facilitator.html), migration 035.
// Admins, and facilitators of this cohort only.
//   GET  ?cohortId -> { autoReminders, today, students: [{ id, fullName, email, pending, lastReminder, autoToday }] }
//   POST { action: 'send', cohortId, userIds?, note?, dryRun? }  -> email students with pending work
//   POST { action: 'auto', cohortId, enabled }                    -> turn the daily automatic reminders on/off
exports.handler = async (event) => {
    const sessionUser = getSessionUser(event);
    const auth = await requireRole(sessionUser, ['admin', 'instructor']);
    if (!auth.ok) return json(auth.statusCode, { error: auth.error });
    const sql = getDb();

    let body = {};
    if (event.httpMethod === 'POST') {
        try { body = JSON.parse(event.body || '{}'); } catch (err) { return json(400, { error: 'Invalid request body' }); }
    } else if (event.httpMethod !== 'GET') {
        return json(405, { error: 'Method Not Allowed' });
    }
    const cohortId = event.httpMethod === 'GET' ? (event.queryStringParameters || {}).cohortId : body.cohortId;
    if (!isUuid(cohortId)) return json(400, { error: 'Missing cohortId.' });
    const allowed = await cohortAllowed(sql, auth, sessionUser, cohortId);
    if (!allowed.ok) return json(allowed.statusCode, { error: allowed.error });

    const view = async (extra = {}) => {
        const data = await loadCohortPending(sql, cohortId);
        if (!data) return json(404, { error: 'Cohort not found.' });
        const manilaYmd = (d) => new Date(new Date(d).getTime() + 8 * 3600 * 1000).toISOString().slice(0, 10);
        const [b] = await sql`select max(greatest(coalesce(announced_at, 'epoch'), coalesce(resume_reminded_at, 'epoch'))) as at from cohort_breaks where cohort_id = ${cohortId}`;
        const breakYmd = b && b.at && new Date(b.at).getTime() > 0 ? manilaYmd(b.at) : null;
        const lastFor = (s) => [s.lastReminder ? manilaYmd(s.lastReminder.at) : null, breakYmd].filter(Boolean).sort().pop() || null;
        return json(200, {
            cohort: { id: data.cohort.id, name: data.cohort.name, completed: Boolean(data.cohort.completed_on) },
            autoReminders: data.cohort.auto_reminders,
            rules: { dueSoonDays: DUE_SOON_DAYS, overdueEveryDays: OVERDUE_EVERY_DAYS, minGapDays: MIN_GAP_DAYS },
            today: data.today,
            students: data.students.map((s) => ({
                ...s,
                autoToday: data.cohort.auto_reminders && !data.cohort.completed_on
                    ? autoKind(s.pending, lastFor(s), data.today) : null
            })),
            ...extra
        });
    };

    if (event.httpMethod === 'GET') return view();

    if (body.action === 'auto') {
        await sql`update cohorts set auto_reminders = ${Boolean(body.enabled)} where id = ${cohortId}`;
        return view({ saved: true });
    }
    if (body.action !== 'send') return json(400, { error: 'Unknown action.' });

    const userIds = Array.isArray(body.userIds) ? body.userIds.filter(isUuid) : null;
    const note = body.note ? String(body.note).trim().slice(0, 2000) || null : null;
    const out = await sendReminders(sql, cohortId, { userIds, note, dryRun: Boolean(body.dryRun), sentBy: sessionUser.id });
    if (body.dryRun) return json(200, { preview: out.results.slice(0, 50), count: out.results.length });
    return view({ emailed: out.results });
};
