const { getDb } = require('./_lib/db');
const { getSessionUser } = require('./_lib/auth');
const { requireRole } = require('./_lib/roles');
const { weekEndsAt } = require('./_lib/courseFiles');
const { withBreaks } = require('./_lib/schedule');
const { cohortAllowed } = require('./_lib/facilitators');

const json = (statusCode, data) => ({ statusCode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });

// Bootcamp content unlocking for a cohort (admin/cohorts.html → Materials).
//   GET  ?cohortId=...                               -> { files, autoWeek, override, nextUnlock, durationWeeks }
//   POST { cohortId, unlockedThroughWeek: n | null } -> set / clear the early-unlock override
exports.handler = async (event) => {
    const sessionUser = getSessionUser(event);
    const auth = await requireRole(sessionUser, ['admin', 'instructor']);
    if (!auth.ok) return json(auth.statusCode, { error: auth.error });
    const sql = getDb();

    const load = async (id) => (await sql`
        select id, course_id, start_date, schedule_type, duration_weeks, completed_on, unlocked_through_week
        from cohorts where id = ${id}
    `)[0];
    const loadWithBreaks = async (id) => { const row = await load(id); if (row) await withBreaks(sql, row); return row; };

    let c;
    if (event.httpMethod === 'POST') {
        let body;
        try { body = JSON.parse(event.body || '{}'); } catch (err) { return json(400, { error: 'Invalid request body' }); }
        c = await loadWithBreaks(String(body.cohortId || ''));
        if (!c) return json(404, { error: 'Cohort not found.' });
        const allowed = await cohortAllowed(sql, auth, sessionUser, c.id);
        if (!allowed.ok) return json(allowed.statusCode, { error: allowed.error });
        const n = body.unlockedThroughWeek == null || body.unlockedThroughWeek === '' ? null : Number(body.unlockedThroughWeek);
        if (n !== null && !(Number.isInteger(n) && n >= 1 && n <= c.duration_weeks)) return json(400, { error: 'Pick a week of this cohort.' });
        await sql`update cohorts set unlocked_through_week = ${n} where id = ${c.id}`;
        c = await loadWithBreaks(c.id);
    } else if (event.httpMethod === 'GET') {
        c = await loadWithBreaks(String((event.queryStringParameters || {}).cohortId || ''));
        if (!c) return json(404, { error: 'Cohort not found.' });
        const allowed = await cohortAllowed(sql, auth, sessionUser, c.id);
        if (!allowed.ok) return json(allowed.statusCode, { error: allowed.error });
    } else {
        return json(405, { error: 'Method Not Allowed' });
    }

    const [{ files }] = await sql`select count(*)::int as files from course_week_files where course_id = ${c.course_id}`;
    const now = new Date();
    let autoWeek = 0;
    let nextUnlock = null;
    for (let w = 1; w <= c.duration_weeks; w++) {
        const at = weekEndsAt(c, w);
        if (at <= now) autoWeek = w;
        else { nextUnlock = { week: w, at: at.toISOString() }; break; }
    }
    return json(200, {
        files,
        completed: Boolean(c.completed_on),
        autoWeek,
        override: c.unlocked_through_week,
        nextUnlock,
        durationWeeks: c.duration_weeks
    });
};
