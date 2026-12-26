const { getDb } = require('./_lib/db');
const { toDateString } = require('./_lib/dates');
const { withBreaks, firstClassAfter, buildSchedule, addDays, todayManila } = require('./_lib/schedule');
const { sendBreakNotice } = require('./_lib/classNotices');
const { notifyAdmins } = require('./_lib/adminNotify');

// Daily, 9 AM Manila (netlify.toml). For every running cohort's breaks with
// auto_notify on, so students are never left guessing:
//   1. announcement -- if nobody emailed it yet and the break starts within 3 days
//      (or is already running)
//   2. resume reminder -- 2 days before the first class after the break
// Each is sent once (announced_at / resume_reminded_at). Admins get a bell
// notification of what went out.
const ANNOUNCE_DAYS_BEFORE = 3;
const RESUME_DAYS_BEFORE = 2;

async function run(sql, now = new Date(), send = sendBreakNotice) {
    const today = todayManila(now);
    const rows = await sql`
        select b.id, b.cohort_id, b.starts_on, b.ends_on, b.reason, b.announced_at, b.resume_reminded_at,
               co.name as cohort_name, co.start_date, co.schedule_type, co.duration_weeks
        from cohort_breaks b join cohorts co on co.id = b.cohort_id
        where b.auto_notify and co.completed_on is null
          and (b.announced_at is null or b.resume_reminded_at is null)
    `;
    const log = [];
    for (const b of rows) {
        const cohort = { id: b.cohort_id, start_date: b.start_date, schedule_type: b.schedule_type, duration_weeks: b.duration_weeks };
        await withBreaks(sql, cohort);
        const starts = toDateString(b.starts_on);
        const ends = toDateString(b.ends_on);
        const s = buildSchedule(cohort);
        const hasSkips = s.skipped.some((x) => x.ymd >= starts && x.ymd <= ends);
        if (!hasSkips) continue;
        const resumes = firstClassAfter(cohort, ends);

        if (!b.announced_at && today >= addDays(starts, -ANNOUNCE_DAYS_BEFORE) && today <= ends) {
            const out = await send(sql, b.cohort_id, b.id, 'announce');
            log.push({ cohort: b.cohort_name, kind: 'announce', sent: out.results.filter((r) => r.sent).length, of: out.results.length });
        }
        if (!b.resume_reminded_at && resumes && today >= addDays(resumes.ymd, -RESUME_DAYS_BEFORE) && today <= resumes.ymd) {
            const out = await send(sql, b.cohort_id, b.id, 'resume');
            log.push({ cohort: b.cohort_name, kind: 'resume', sent: out.results.filter((r) => r.sent).length, of: out.results.length });
        }
    }
    return log;
}

exports.handler = async () => {
    const sql = getDb();
    const log = await run(sql);
    for (const l of log) {
        console.log('Class notice', JSON.stringify(l));
        try {
            await notifyAdmins(sql, {
                kind: 'schedule',
                title: `${l.kind === 'resume' ? 'Class-resumes reminder' : 'No-class announcement'} sent: ${l.cohort}`,
                body: `${l.sent} of ${l.of} students emailed`,
                link: '/admin/cohorts.html'
            });
        } catch (err) { console.error('notifyAdmins failed', err.message); }
    }
    return { statusCode: 200, body: JSON.stringify(log) };
};

exports.run = run;
