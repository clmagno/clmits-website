const { getDb } = require('./_lib/db');
const { getSessionUser } = require('./_lib/auth');
const { requireRole } = require('./_lib/roles');
const { KINDS, classDate, withEmbed } = require('./_lib/materials');
const { withBreaks } = require('./_lib/schedule');
const { toDateString } = require('./_lib/dates');
const { cohortAllowed } = require('./_lib/facilitators');

// Class materials editor ("Materials" on admin/cohorts.html). No student
// data here, so facilitators may post too -- but only to their own cohorts.
//   GET    ?cohortId=...                        -> { cohort, materials }
//   POST   { cohortId, week, kind, title, url }
//   PUT    { id, week, kind, title, url }
//   DELETE ?id=...
const json = (statusCode, data) => ({ statusCode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });

function parseFields(body) {
    const week = body.week === '' || body.week == null ? null : Number(body.week);
    const kind = String(body.kind || '');
    const title = String(body.title || '').trim().slice(0, 200);
    let url;
    try {
        url = new URL(String(body.url || '').trim());
    } catch (err) {
        return { error: 'Paste a full link starting with https://' };
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return { error: 'The link should start with https://' };
    if (week !== null && (!Number.isInteger(week) || week < 1 || week > 52)) return { error: 'Week must be a whole number from 1 to 52, or blank for general resources.' };
    if (!KINDS.includes(kind)) return { error: 'Pick a type.' };
    if (!title) return { error: 'Title is required.' };
    return { fields: { week, kind, title, url: url.toString().slice(0, 1000) } };
}

exports.handler = async (event) => {
    const sessionUser = getSessionUser(event);
    const auth = await requireRole(sessionUser, ['admin', 'instructor']);
    if (!auth.ok) return json(auth.statusCode, { error: auth.error });

    const sql = getDb();
    const qs = event.queryStringParameters || {};

    if (event.httpMethod === 'GET') {
        const [cohort] = await sql`select id, start_date, schedule_type, duration_weeks from cohorts where id = ${qs.cohortId || null}`;
        if (!cohort) return json(404, { error: 'Cohort not found.' });
        const allowed = await cohortAllowed(sql, auth, sessionUser, cohort.id);
        if (!allowed.ok) return json(allowed.statusCode, { error: allowed.error });
        await withBreaks(sql, cohort);
        const materials = await sql`
            select id, week, kind, title, url, created_at, (drive_file_id is not null) as from_drive
            from cohort_materials where cohort_id = ${cohort.id}
            order by week nulls first, created_at
        `;
        return json(200, {
            cohort: { id: cohort.id, startDate: toDateString(cohort.start_date), durationWeeks: cohort.duration_weeks },
            materials: materials.map((m) => ({ ...withEmbed(m), class_date: classDate(cohort, m.week) }))
        });
    }

    if (event.httpMethod === 'DELETE') {
        if (!qs.id) return json(400, { error: 'Missing id.' });
        const [owner] = await sql`select cohort_id from cohort_materials where id = ${qs.id}`;
        if (!owner) return json(200, { ok: true });
        const allowed = await cohortAllowed(sql, auth, sessionUser, owner.cohort_id);
        if (!allowed.ok) return json(allowed.statusCode, { error: allowed.error });
        // A synced Drive file deleted here stays hidden: the next sync won't re-add it.
        const [gone] = await sql`delete from cohort_materials where id = ${qs.id} returning cohort_id, drive_file_id`;
        if (gone && gone.drive_file_id) {
            await sql`insert into drive_sync_ignored (cohort_id, drive_file_id) values (${gone.cohort_id}, ${gone.drive_file_id}) on conflict do nothing`;
        }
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
        const [cohort] = await sql`select id from cohorts where id = ${String(body.cohortId || '')}`;
        if (!cohort) return json(404, { error: 'Cohort not found.' });
        const allowed = await cohortAllowed(sql, auth, sessionUser, cohort.id);
        if (!allowed.ok) return json(allowed.statusCode, { error: allowed.error });
        const [row] = await sql`
            insert into cohort_materials (cohort_id, week, kind, title, url)
            values (${cohort.id}, ${fields.week}, ${fields.kind}, ${fields.title}, ${fields.url})
            returning id
        `;
        return json(201, { id: row.id });
    }

    if (event.httpMethod === 'PUT') {
        const [owner] = await sql`select cohort_id from cohort_materials where id = ${String(body.id || '')}`;
        if (!owner) return json(404, { error: 'Material not found.' });
        const allowed = await cohortAllowed(sql, auth, sessionUser, owner.cohort_id);
        if (!allowed.ok) return json(allowed.statusCode, { error: allowed.error });
        const [row] = await sql`
            update cohort_materials
            set week = ${fields.week}, kind = ${fields.kind}, title = ${fields.title}, url = ${fields.url}
            where id = ${String(body.id || '')}
            returning id
        `;
        if (!row) return json(404, { error: 'Material not found.' });
        return json(200, { ok: true });
    }

    return json(405, { error: 'Method Not Allowed' });
};
