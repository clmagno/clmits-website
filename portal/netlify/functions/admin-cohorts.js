const { getDb } = require('./_lib/db');
const { getSessionUser } = require('./_lib/auth');
const { requireRole } = require('./_lib/roles');
const { createCohortEvent, getConnectedAccount } = require('./_lib/googleCalendar');
const { toDateString } = require('./_lib/dates');

// Completion fields (migration 024): blank date = not completed.
function completionFields(body) {
    const completedOn = body.completedOn ? String(body.completedOn).trim() : null;
    if (completedOn && !/^\d{4}-\d{2}-\d{2}$/.test(completedOn)) return { error: 'Completion date must be a valid date.' };
    const certificateTitle = body.certificateTitle ? String(body.certificateTitle).trim().slice(0, 120) : null;
    const certificatePrefix = body.certificatePrefix ? String(body.certificatePrefix).trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 30) : null;
    return { completedOn, certificateTitle, certificatePrefix };
}

// Admin-only -- a cohort roster exposes attendee PII (name, email, phone),
// same stricter gating as the Students/Registrations pages.

function weekdayMatchesSchedule(dateYMD, scheduleType) {
    const [y, m, d] = dateYMD.split('-').map(Number);
    const day = new Date(y, m - 1, d).getDay(); // local-component construction, no TZ string-parsing risk
    if (scheduleType === 'weekend') return day === 6; // Saturday
    return day === 2 || day === 3 || day === 5; // Tue/Wed/Fri
}

exports.handler = async (event) => {
    const sessionUser = getSessionUser(event);
    const auth = await requireRole(sessionUser, ['admin']);
    if (!auth.ok) {
        return { statusCode: auth.statusCode, body: JSON.stringify({ error: auth.error }) };
    }

    const sql = getDb();
    const qs = event.queryStringParameters || {};

    if (event.httpMethod === 'GET' && qs.id) {
        const [cohort] = await sql`
            select co.*, c.title as course_title, c.slug as course_slug
            from cohorts co join courses c on c.id = co.course_id
            where co.id = ${qs.id}
        `;
        if (!cohort) {
            return { statusCode: 404, body: JSON.stringify({ error: 'Cohort not found.' }) };
        }
        const roster = await sql`
            select u.id as user_id, u.full_name, u.email, u.phone, ce.status, ce.tier, ce.enrolled_at,
                   ce.certificate_no, ce.certificate_name,
                   exists(select 1 from bootcamp_registrations r
                          where lower(r.email) = lower(u.email) and r.offering_slug = ${cohort.course_slug}) as has_booking
            from cohort_enrollments ce join users u on u.id = ce.user_id
            where ce.cohort_id = ${qs.id} and (${Boolean(qs.includeInactive)} or u.deactivated_at is null)
            order by ce.enrolled_at desc
        `;
        return {
            statusCode: 200,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ cohort: { ...cohort, start_date: toDateString(cohort.start_date), completed_on: cohort.completed_on ? toDateString(cohort.completed_on) : null }, roster })
        };
    }

    if (event.httpMethod === 'GET') {
        const cohorts = await sql`
            select co.id, co.name, co.schedule_type, co.start_date, co.duration_weeks,
                   co.meet_link, co.drive_folder_url, co.capacity_early_bird, co.capacity_standard, co.created_at,
                   co.completed_on, co.certificate_title, co.certificate_prefix,
                   c.title as course_title, c.slug as course_slug,
                   (select count(*)::int from cohort_enrollments ce where ce.cohort_id = co.id and ce.status = 'active' and ce.tier = 'early_bird') as active_early_bird,
                   (select count(*)::int from cohort_enrollments ce where ce.cohort_id = co.id and ce.status = 'active' and ce.tier = 'standard') as active_standard,
                   (select coalesce(json_agg(coalesce(u.full_name, u.email) order by u.full_name), '[]'::json)
                      from cohort_facilitators cf join users u on u.id = cf.user_id where cf.cohort_id = co.id) as facilitators
            from cohorts co join courses c on c.id = co.course_id
            order by co.start_date desc
        `;
        const account = await getConnectedAccount();
        const cohortsOut = cohorts.map((c) => ({ ...c, start_date: toDateString(c.start_date), completed_on: c.completed_on ? toDateString(c.completed_on) : null }));
        return {
            statusCode: 200,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ cohorts: cohortsOut, googleConnected: Boolean(account), googleEmail: account ? account.connected_email : null })
        };
    }

    if (event.httpMethod === 'POST') {
        let body;
        try {
            body = JSON.parse(event.body || '{}');
        } catch (err) {
            return { statusCode: 400, body: JSON.stringify({ error: 'Invalid request body' }) };
        }

        const courseId = String(body.courseId || '').trim();
        const name = String(body.name || '').trim();
        const scheduleType = String(body.scheduleType || '').trim();
        const startDate = String(body.startDate || '').trim();
        const durationWeeks = Number(body.durationWeeks) || 0;
        const driveFolderUrl = body.driveFolderUrl ? String(body.driveFolderUrl).trim() : null;
        const meetLink = body.meetLink ? String(body.meetLink).trim() : null;
        const autoCreateMeet = Boolean(body.autoCreateMeet);
        const capacityEarlyBird = body.capacityEarlyBird !== undefined && body.capacityEarlyBird !== '' ? Number(body.capacityEarlyBird) : null;
        const capacityStandard = body.capacityStandard !== undefined && body.capacityStandard !== '' ? Number(body.capacityStandard) : null;

        if (!courseId || !name || !['weekday', 'weekend'].includes(scheduleType) || !/^\d{4}-\d{2}-\d{2}$/.test(startDate) || durationWeeks < 1) {
            return { statusCode: 400, body: JSON.stringify({ error: 'Missing or invalid cohort fields.' }) };
        }
        if (!weekdayMatchesSchedule(startDate, scheduleType)) {
            return {
                statusCode: 400,
                body: JSON.stringify({
                    error: scheduleType === 'weekend'
                        ? 'Start date must be a Saturday for a weekend cohort.'
                        : 'Start date must be a Tuesday, Wednesday, or Friday for a weekday cohort.'
                })
            };
        }

        const [course] = await sql`select id, title from courses where id = ${courseId}`;
        if (!course) {
            return { statusCode: 404, body: JSON.stringify({ error: 'Course not found.' }) };
        }

        let finalMeetLink = meetLink;
        let googleEventId = null;

        if (autoCreateMeet) {
            try {
                const result = await createCohortEvent({
                    summary: `${course.title} — ${name}`,
                    description: `CLMITS live cohort: ${course.title} (${name}). Managed from the admin portal.`,
                    startDate,
                    scheduleType,
                    durationWeeks
                });
                finalMeetLink = result.meetLink;
                googleEventId = result.eventId;
            } catch (err) {
                return { statusCode: 502, body: JSON.stringify({ error: `Could not create the Google Calendar event: ${err.message}` }) };
            }
        }

        const [cohort] = await sql`
            insert into cohorts (course_id, name, schedule_type, start_date, duration_weeks, meet_link, google_calendar_event_id, drive_folder_url, capacity_early_bird, capacity_standard)
            values (${courseId}, ${name}, ${scheduleType}, ${startDate}, ${durationWeeks}, ${finalMeetLink}, ${googleEventId}, ${driveFolderUrl}, ${capacityEarlyBird}, ${capacityStandard})
            returning id
        `;

        return { statusCode: 201, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: cohort.id }) };
    }

    if (event.httpMethod === 'PUT') {
        let body;
        try {
            body = JSON.parse(event.body || '{}');
        } catch (err) {
            return { statusCode: 400, body: JSON.stringify({ error: 'Invalid request body' }) };
        }

        const id = String(body.id || '').trim();
        if (!id) {
            return { statusCode: 400, body: JSON.stringify({ error: 'Missing cohort id.' }) };
        }

        const [existing] = await sql`select id from cohorts where id = ${id}`;
        if (!existing) {
            return { statusCode: 404, body: JSON.stringify({ error: 'Cohort not found.' }) };
        }

        const name = String(body.name || '').trim();
        const scheduleType = String(body.scheduleType || '').trim();
        const startDate = String(body.startDate || '').trim();
        const durationWeeks = Number(body.durationWeeks) || 0;
        const driveFolderUrl = body.driveFolderUrl ? String(body.driveFolderUrl).trim() : null;
        const meetLink = body.meetLink ? String(body.meetLink).trim() : null;
        const capacityEarlyBird = body.capacityEarlyBird !== undefined && body.capacityEarlyBird !== '' ? Number(body.capacityEarlyBird) : null;
        const capacityStandard = body.capacityStandard !== undefined && body.capacityStandard !== '' ? Number(body.capacityStandard) : null;

        if (!name || !['weekday', 'weekend'].includes(scheduleType) || !/^\d{4}-\d{2}-\d{2}$/.test(startDate) || durationWeeks < 1) {
            return { statusCode: 400, body: JSON.stringify({ error: 'Missing or invalid cohort fields.' }) };
        }

        const completion = completionFields(body);
        if (completion.error) return { statusCode: 400, body: JSON.stringify({ error: completion.error }) };

        await sql`
            update cohorts
            set name = ${name}, schedule_type = ${scheduleType}, start_date = ${startDate},
                duration_weeks = ${durationWeeks}, drive_folder_url = ${driveFolderUrl}, meet_link = ${meetLink},
                capacity_early_bird = ${capacityEarlyBird}, capacity_standard = ${capacityStandard},
                completed_on = ${completion.completedOn}, certificate_title = ${completion.certificateTitle},
                certificate_prefix = ${completion.certificatePrefix}
            where id = ${id}
        `;

        return { statusCode: 200, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ok: true }) };
    }

    if (event.httpMethod === 'DELETE') {
        const id = qs.id;
        if (!id) {
            return { statusCode: 400, body: JSON.stringify({ error: 'Missing cohort id.' }) };
        }
        await sql`delete from cohorts where id = ${id}`;
        return { statusCode: 200, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ok: true }) };
    }

    return { statusCode: 405, body: 'Method Not Allowed' };
};
