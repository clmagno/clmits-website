const { getDb } = require('./_lib/db');
const { getSessionUser } = require('./_lib/auth');
const { classDate, withEmbed } = require('./_lib/materials');

// Self-scoped: a student's class materials for their own active cohort.
// GET -> { weeks: [{ week, class_date, items }], general: [items] }
exports.handler = async (event) => {
    if (event.httpMethod !== 'GET') {
        return { statusCode: 405, body: 'Method Not Allowed' };
    }
    const sessionUser = getSessionUser(event);
    if (!sessionUser) {
        return { statusCode: 401, body: JSON.stringify({ error: 'Not signed in.' }) };
    }

    const sql = getDb();
    const [cohort] = await sql`
        select co.id, co.start_date
        from cohort_enrollments ce join cohorts co on co.id = ce.cohort_id
        where ce.user_id = ${sessionUser.id} and ce.status = 'active'
        order by co.start_date desc
        limit 1
    `;
    if (!cohort) {
        return { statusCode: 404, body: JSON.stringify({ error: 'You’re not enrolled in a live cohort.' }) };
    }

    const rows = await sql`
        select id, week, kind, title, url, created_at
        from cohort_materials where cohort_id = ${cohort.id}
        order by week nulls first, created_at
    `;

    const byWeek = new Map();
    const general = [];
    for (const row of rows.map(withEmbed)) {
        if (row.week == null) { general.push(row); continue; }
        if (!byWeek.has(row.week)) byWeek.set(row.week, []);
        byWeek.get(row.week).push(row);
    }
    const weeks = [...byWeek.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([week, items]) => ({ week, class_date: classDate(cohort.start_date, week), items }));

    return {
        statusCode: 200,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store, private' },
        body: JSON.stringify({ weeks, general })
    };
};
