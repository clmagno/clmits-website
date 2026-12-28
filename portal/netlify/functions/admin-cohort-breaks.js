const { getDb } = require('./_lib/db');
const { getSessionUser } = require('./_lib/auth');
const { requireRole } = require('./_lib/roles');
const { toDateString } = require('./_lib/dates');
const { buildSchedule, dueDate, finalClassDate, firstClassAfter, withBreaks, todayManila, manilaInstant } = require('./_lib/schedule');
const { holidayOn } = require('./_lib/phHolidays');
const { syncClassAccessQuietly } = require('./_lib/classAccess');
const { sendBreakNotice } = require('./_lib/classNotices');
const { cohortAllowed } = require('./_lib/facilitators');

const json = (statusCode, data) => ({ statusCode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
const YMD = /^\d{4}-\d{2}-\d{2}$/;

// Admin -> Cohorts -> "Schedule & breaks" (migration 032), and the same panel
// on facilitator.html for facilitators of that cohort (migration 033).
//   GET  ?cohortId                          -> class-by-class schedule, breaks, holiday warnings, due dates
//   POST { action: 'preview', cohortId, startsOn, endsOn }       -> what moves if this break is added
//   POST { action: 'add', cohortId, startsOn, endsOn, reason, message, notify: 'now'|'auto'|'off' }
//   POST { action: 'update', id, reason, message, autoNotify }
//   POST { action: 'remove', id }
//   POST { action: 'email', id, kind: 'announce'|'resume', dryRun }  -> send (or preview) to the roster
//   POST { action: 'catchup', cohortId, dueOn: 'YYYY-MM-DD'|null, throughWeek }  -> catch-up deadline (migration 034)
// Adding/removing a break re-syncs the Google Calendar series right away (and
// the hourly sync keeps it right afterwards).

async function loadCohort(sql, id) {
    const [c] = await sql`
        select co.id, co.name, co.course_id, co.start_date, co.schedule_type, co.duration_weeks, co.completed_on,
               co.google_calendar_event_id, co.access_sync_error, c.title as course_title
        from cohorts co join courses c on c.id = co.course_id where co.id = ${String(id || '')}
    `;
    if (c) await withBreaks(sql, c);
    return c || null;
}

function overview(cohort, activities, breakRows, now = new Date()) {
    const s = buildSchedule(cohort);
    const today = todayManila(now);
    const classes = s.classes.map((c) => ({
        date: c.ymd,
        week: c.week,
        held: manilaInstant(c.ymd, s.pattern.end) <= now,
        holiday: holidayOn(c.ymd)
    }));
    return {
        cohort: {
            id: cohort.id, name: cohort.name, courseTitle: cohort.course_title, scheduleType: cohort.schedule_type,
            startDate: toDateString(cohort.start_date), durationWeeks: cohort.duration_weeks,
            completed: Boolean(cohort.completed_on), hasCalendar: Boolean(cohort.google_calendar_event_id),
            accessSyncError: cohort.access_sync_error || null
        },
        today,
        finalClass: finalClassDate(cohort),
        catchup: cohort.catchup || null,
        classes,
        skipped: s.skipped,
        // Upcoming class days on a Philippine holiday -- the admin decides.
        holidayWarnings: classes.filter((c) => !c.held && c.holiday).map((c) => ({ date: c.date, week: c.week, holiday: c.holiday })),
        breaks: breakRows.map((b) => {
            const starts = toDateString(b.starts_on);
            const ends = toDateString(b.ends_on);
            const resumes = firstClassAfter(cohort, ends);
            return {
                id: b.id, startsOn: starts, endsOn: ends, reason: b.reason, message: b.message, autoNotify: b.auto_notify,
                announcedAt: b.announced_at, resumeRemindedAt: b.resume_reminded_at,
                skipped: s.skipped.filter((x) => x.ymd >= starts && x.ymd <= ends).map((x) => x.ymd),
                resumes: resumes ? { date: resumes.ymd, week: resumes.week } : null,
                past: ends < today
            };
        }),
        activities: activities.map((a) => ({ id: a.id, title: a.title, week: a.week, dueDate: dueDate(cohort, a.week) }))
    };
}

exports.handler = async (event) => {
    const sessionUser = getSessionUser(event);
    const auth = await requireRole(sessionUser, ['admin', 'instructor']);
    if (!auth.ok) return json(auth.statusCode, { error: auth.error });
    const sql = getDb();

    const respond = async (cohort, extra = {}) => {
        const fresh = await loadCohort(sql, cohort.id);
        const activities = await sql`select id, title, week from activities where course_id = ${fresh.course_id} and week is not null order by position`;
        const rows = await sql`select * from cohort_breaks where cohort_id = ${fresh.id} order by starts_on`;
        return json(200, { ...overview(fresh, activities, rows), ...extra });
    };

    if (event.httpMethod === 'GET') {
        const cohort = await loadCohort(sql, (event.queryStringParameters || {}).cohortId);
        if (!cohort) return json(404, { error: 'Cohort not found.' });
        const allowed = await cohortAllowed(sql, auth, sessionUser, cohort.id);
        if (!allowed.ok) return json(allowed.statusCode, { error: allowed.error });
        return respond(cohort);
    }
    if (event.httpMethod !== 'POST') return json(405, { error: 'Method Not Allowed' });

    let body;
    try { body = JSON.parse(event.body || '{}'); } catch (err) { return json(400, { error: 'Invalid request body' }); }
    const action = body.action;

    // Actions on an existing break.
    if (['update', 'remove', 'email'].includes(action)) {
        const [brk] = await sql`select * from cohort_breaks where id = ${String(body.id || '')}`;
        if (!brk) return json(404, { error: 'Break not found.' });
        const allowed = await cohortAllowed(sql, auth, sessionUser, brk.cohort_id);
        if (!allowed.ok) return json(allowed.statusCode, { error: allowed.error });
        const cohort = await loadCohort(sql, brk.cohort_id);

        if (action === 'remove') {
            await sql`delete from cohort_breaks where id = ${brk.id}`;
            const access = await syncClassAccessQuietly(sql, cohort.id);
            return respond(cohort, { removed: true, calendar: access && access.calendar });
        }
        if (action === 'update') {
            const reason = body.reason != null ? String(body.reason).trim().slice(0, 120) || 'No class' : brk.reason;
            const message = body.message != null ? (String(body.message).trim().slice(0, 3000) || null) : brk.message;
            const autoNotify = body.autoNotify != null ? Boolean(body.autoNotify) : brk.auto_notify;
            await sql`update cohort_breaks set reason = ${reason}, message = ${message}, auto_notify = ${autoNotify} where id = ${brk.id}`;
            return respond(cohort, { updated: true });
        }
        // email
        const kind = body.kind === 'resume' ? 'resume' : 'announce';
        try {
            const out = await sendBreakNotice(sql, cohort.id, brk.id, kind, { dryRun: Boolean(body.dryRun) });
            if (body.dryRun) return json(200, { preview: out.results.slice(0, 50), count: out.results.length });
            return respond(cohort, { emailed: out.results });
        } catch (err) {
            return json(400, { error: err.message });
        }
    }

    // preview / add a new break.
    const cohort = await loadCohort(sql, body.cohortId);
    if (!cohort) return json(404, { error: 'Cohort not found.' });
    const allowed = await cohortAllowed(sql, auth, sessionUser, cohort.id);
    if (!allowed.ok) return json(allowed.statusCode, { error: allowed.error });

    if (action === 'catchup') {
        if (body.dueOn == null || body.dueOn === '') {
            await sql`update cohorts set catchup_due_on = null, catchup_through_week = null where id = ${cohort.id}`;
            return respond(cohort, { catchupSaved: true });
        }
        const dueOn = String(body.dueOn);
        const throughWeek = Number(body.throughWeek);
        if (!YMD.test(dueOn)) return json(400, { error: 'Pick the catch-up date.' });
        if (!(Number.isInteger(throughWeek) && throughWeek >= 1 && throughWeek <= cohort.duration_weeks)) return json(400, { error: 'Pick the last week it covers.' });
        if (dueOn < toDateString(cohort.start_date)) return json(400, { error: 'That’s before this cohort’s first class.' });
        await sql`update cohorts set catchup_due_on = ${dueOn}, catchup_through_week = ${throughWeek} where id = ${cohort.id}`;
        return respond(cohort, { catchupSaved: true });
    }
    const startsOn = String(body.startsOn || '');
    const endsOn = String(body.endsOn || body.startsOn || '');
    if (!YMD.test(startsOn) || !YMD.test(endsOn)) return json(400, { error: 'Pick the first and last day with no class.' });
    if (endsOn < startsOn) return json(400, { error: 'The last day can’t be before the first day.' });
    if (startsOn < toDateString(cohort.start_date)) return json(400, { error: 'That’s before this cohort’s first class.' });
    const clash = (cohort.breaks || []).find((b) => !(endsOn < toDateString(b.starts_on) || startsOn > toDateString(b.ends_on)));
    if (clash) return json(400, { error: `That overlaps the existing break “${clash.reason}”. Edit or remove that one instead.` });

    const before = { ...cohort, breaks: [...cohort.breaks] };
    const after = { ...cohort, breaks: [...cohort.breaks, { id: 'new', starts_on: startsOn, ends_on: endsOn, reason: body.reason || 'No class' }] };
    const sAfter = buildSchedule(after);
    const skipped = sAfter.skipped.filter((x) => x.ymd >= startsOn && x.ymd <= endsOn).map((x) => x.ymd);
    if (!skipped.length) return json(400, { error: 'No class falls in those dates, so nothing would change.' });
    const activities = await sql`select id, title, week from activities where course_id = ${cohort.course_id} and week is not null order by position`;
    const resumes = firstClassAfter(after, endsOn);
    const impact = {
        skipped,
        resumes: resumes ? { date: resumes.ymd, week: resumes.week } : null,
        finalClass: { before: finalClassDate(before), after: finalClassDate(after) },
        dueChanges: activities
            .map((a) => ({ title: a.title, week: a.week, before: dueDate(before, a.week), after: dueDate(after, a.week) }))
            .filter((a) => a.before !== a.after),
        pastDays: skipped.filter((d) => d < todayManila()).length
    };
    if (action === 'preview') return json(200, { impact });
    if (action !== 'add') return json(400, { error: 'Unknown action.' });

    const notify = ['now', 'auto', 'off'].includes(body.notify) ? body.notify : 'auto';
    const reason = String(body.reason || '').trim().slice(0, 120) || 'No class';
    const message = String(body.message || '').trim().slice(0, 3000) || null;
    const [row] = await sql`
        insert into cohort_breaks (cohort_id, starts_on, ends_on, reason, message, auto_notify, created_by)
        values (${cohort.id}, ${startsOn}, ${endsOn}, ${reason}, ${message}, ${notify !== 'off'}, ${sessionUser.id})
        returning id
    `;
    const access = await syncClassAccessQuietly(sql, cohort.id); // calendar drops the skipped days now
    let emailed = null;
    if (notify === 'now') {
        try { emailed = (await sendBreakNotice(sql, cohort.id, row.id, 'announce')).results; }
        catch (err) { emailed = [{ sent: false, error: err.message }]; }
    }
    return respond(cohort, { added: row.id, impact, emailed, calendar: access && access.calendar });
};
