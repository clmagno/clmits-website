const { getDb } = require('./_lib/db');
const { getSessionUser } = require('./_lib/auth');
const { requireRole } = require('./_lib/roles');
const { toDateString } = require('./_lib/dates');
const { loadCohortPending } = require('./_lib/activityReminders');
const { withBreaks, nextClass, finalClassDate, breakNotices, weekForDate, dueDate, todayManila } = require('./_lib/schedule');

const json = (statusCode, data) => ({ statusCode, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store, private' }, body: JSON.stringify(data) });

// The facilitator dashboard (facilitator.html, migration 033).
//   GET -> { cohorts: [...], reviewQueue: [...], preview }
// Facilitators get the cohorts they're assigned to. An admin gets the cohorts
// they facilitate, or (preview: true) every running cohort if they facilitate none.
// No payments, phone numbers or other cohorts' data are returned.
exports.handler = async (event) => {
    if (event.httpMethod !== 'GET') return json(405, { error: 'Method Not Allowed' });
    const sessionUser = getSessionUser(event);
    const auth = await requireRole(sessionUser, ['admin', 'instructor']);
    if (!auth.ok) return json(auth.statusCode, { error: auth.error });
    const sql = getDb();

    let rows = await sql`
        select co.id, co.name, co.course_id, co.schedule_type, co.start_date, co.duration_weeks, co.completed_on,
               co.meet_link, co.drive_folder_url, c.title as course_title
        from cohort_facilitators cf
        join cohorts co on co.id = cf.cohort_id join courses c on c.id = co.course_id
        where cf.user_id = ${sessionUser.id}
        order by co.completed_on nulls first, co.start_date desc
    `;
    let preview = false;
    if (!rows.length && auth.role === 'admin') {
        preview = true;
        rows = await sql`
            select co.id, co.name, co.course_id, co.schedule_type, co.start_date, co.duration_weeks, co.completed_on,
               co.meet_link, co.drive_folder_url, c.title as course_title
            from cohorts co join courses c on c.id = co.course_id
            where co.completed_on is null order by co.start_date desc
        `;
    }
    await withBreaks(sql, rows);
    const ids = rows.map((r) => r.id);
    if (!ids.length) return json(200, { cohorts: [], reviewQueue: [], preview, role: auth.role });

    const counts = await sql`
        select cohort_id, count(*)::int as n from cohort_enrollments
        where cohort_id = any(${ids}) and status = 'active' group by cohort_id
    `;
    const team = await sql`
        select cf.cohort_id, u.id, coalesce(u.full_name, u.email) as name
        from cohort_facilitators cf join users u on u.id = cf.user_id
        where cf.cohort_id = any(${ids})
    `;
    // Waiting for review: submitted, from students still on the roster.
    const queue = await sql`
        select s.id, s.cohort_id, s.submitted_at, s.url, a.title as activity_title, a.week,
               coalesce(u.full_name, u.email) as student_name
        from submissions s
        join activities a on a.id = s.activity_id
        join users u on u.id = s.user_id
        join cohort_enrollments ce on ce.cohort_id = s.cohort_id and ce.user_id = s.user_id and ce.status = 'active'
        where s.cohort_id = any(${ids}) and s.status = 'submitted'
        order by s.submitted_at
        limit 100
    `;

    const now = new Date();
    const today = todayManila(now);
    // Students with past-due projects, per running cohort (the Reminders badge).
    const overdueBy = {};
    for (const r of rows.filter((x) => !x.completed_on)) {
        const d = await loadCohortPending(sql, r.id, now);
        overdueBy[r.id] = d ? d.students.filter((st) => st.pending.some((p) => p.overdue)).length : 0;
    }
    const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
    const cohorts = rows.map((r) => {
        const running = !r.completed_on;
        const up = running ? nextClass(r, now) : null;
        return {
            id: r.id,
            name: r.name,
            courseTitle: r.course_title,
            scheduleType: r.schedule_type,
            startDate: toDateString(r.start_date),
            durationWeeks: r.duration_weeks,
            completedOn: r.completed_on ? toDateString(r.completed_on) : null,
            meetLink: r.meet_link,
            driveFolderUrl: r.drive_folder_url,
            students: (counts.find((c) => c.cohort_id === r.id) || { n: 0 }).n,
            toReview: queue.filter((q) => q.cohort_id === r.id).length,
            pendingStudents: overdueBy[r.id] || 0,
            team: team.filter((t) => t.cohort_id === r.id && t.id !== sessionUser.id).map((t) => t.name),
            schedule: {
                currentWeek: running ? weekForDate(r, today) : null,
                nextClass: up ? { date: up.ymd, week: up.week, startsAt: up.startsAt } : null,
                finalClass: finalClassDate(r),
                notices: running ? breakNotices(r, now).map((n) => ({
                    reason: n.reason, skipped: n.skipped,
                    resumes: n.resumes ? { date: n.resumes.ymd, week: n.resumes.week } : null
                })) : []
            }
        };
    });

    const reviewQueue = queue.map((q) => {
        const due = q.week ? dueDate(byId[q.cohort_id], q.week) : null;
        const submitted = q.submitted_at ? new Date(new Date(q.submitted_at).getTime() + 8 * 3600 * 1000).toISOString().slice(0, 10) : null;
        return {
            id: q.id, cohortId: q.cohort_id, cohortName: byId[q.cohort_id].name,
            studentName: q.student_name, activityTitle: q.activity_title, week: q.week,
            submittedAt: q.submitted_at, dueDate: due, late: Boolean(due && submitted && submitted > due)
        };
    });

    return json(200, { cohorts, reviewQueue, preview, role: auth.role });
};
