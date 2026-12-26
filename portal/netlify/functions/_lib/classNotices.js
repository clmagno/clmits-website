const { sendMail } = require('./email');
const { toDateString } = require('./dates');
const { scheduleDaysAndTime, firstNameOf } = require('./emailTemplates');
const { buildSchedule, breakNotices, dueDate, finalClassDate, firstClassAfter, withBreaks, todayManila } = require('./schedule');

// Break emails to a cohort (migration 032):
//   announce -- "No class on ... · classes resume ..." + updated due dates + the admin's advice
//   resume   -- "Classes resume this Saturday" two days before the first class after a break
// Each student's email lists THEIR unfinished projects from the weeks already
// covered, with the (shifted) due dates.

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const BASE_STYLE = 'font-family: Arial, Helvetica, sans-serif; font-size: 15px; line-height: 1.6; color: #111;';

function fmtDay(ymd, { weekday = true, year = false } = {}) {
    const [y, m, d] = ymd.split('-').map(Number);
    const dow = DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
    return `${weekday ? `${dow}, ` : ''}${MONTHS[m - 1]} ${d}${year ? `, ${y}` : ''}`;
}

function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function listDays(ymds) {
    const names = ymds.map((x) => fmtDay(x));
    if (names.length <= 2) return names.join(' and ');
    return `${names.slice(0, -1).join('; ')}; and ${names[names.length - 1]}`;
}

// One break, as students see it. brk: a cohort_breaks row; cohort has breaks attached.
function describeBreak(cohort, brk) {
    const n = breakNotices(cohort, new Date(0), 100000).find((x) => x.id === brk.id);
    const s = buildSchedule(cohort);
    const skipped = n ? n.skipped : [];
    const resumes = n ? n.resumes : firstClassAfter(cohort, toDateString(brk.ends_on));
    return { reason: brk.reason || 'No class', message: brk.message || null, skipped, resumes, finalClass: finalClassDate(cohort), perWeek: s.perWeek };
}

// Activities from weeks already covered (before the class that resumes) that this
// student hasn't turned in yet (or that came back for revision).
function pendingFor(activities, submissions, cohort, beforeWeek) {
    const done = new Map(submissions.map((x) => [x.activity_id, x.status]));
    return activities
        .filter((a) => a.week && a.week < beforeWeek)
        .filter((a) => !done.has(a.id) || done.get(a.id) === 'returned')
        .map((a) => ({ title: a.title, week: a.week, due: dueDate(cohort, a.week), returned: done.get(a.id) === 'returned' }));
}

function breakEmail({ kind, fullName, courseTitle, cohortName, scheduleType, info, pending, meetLink, portalUrl, today }) {
    const { time } = scheduleDaysAndTime(scheduleType);
    const r = info.resumes;
    const resumeLine = r ? `${fmtDay(r.ymd)}, ${time} (Week ${r.week})` : 'we will email you the next class date';
    const subject = kind === 'resume'
        ? `Classes resume ${r ? fmtDay(r.ymd) : 'soon'} — ${courseTitle}`
        : `No class ${info.skipped.length === 1 ? `on ${fmtDay(info.skipped[0])}` : `${fmtDay(info.skipped[0], { weekday: false })} – ${fmtDay(info.skipped[info.skipped.length - 1], { weekday: false })}`} · classes resume ${r ? fmtDay(r.ymd, { weekday: false }) : 'soon'} — ${courseTitle}`;

    const pendingHtml = pending.length ? `
        <p style="font-weight:bold;margin-top:24px;">📌 ${kind === 'resume' ? 'BEFORE CLASS, PLEASE SUBMIT' : 'YOUR PROJECTS — UPDATED DUE DATES'}:</p>
        <ul style="padding-left:20px;">${pending.map((p) => `<li><strong>${esc(p.title)}</strong> — ${p.due < today
            ? `was due ${fmtDay(p.due, { weekday: false })}; please submit as soon as you can`
            : `due <strong>${fmtDay(p.due)}</strong>`}${p.returned ? ' (sent back for revision)' : ''}</li>`).join('')}</ul>` : `
        <p style="margin-top:24px;">✅ You're all caught up on projects so far — nice work.</p>`;

    const advice = info.message ? `<p style="font-weight:bold;margin-top:24px;">💡 ${kind === 'resume' ? 'REMINDER' : 'WHILE THERE’S NO CLASS'}:</p><p>${esc(info.message).replace(/\r?\n/g, '<br>')}</p>` : '';
    const link = meetLink ? `<p><strong>Class link (same as before):</strong> <a href="${esc(meetLink)}">${esc(meetLink)}</a></p>` : '';

    const intro = kind === 'resume'
        ? `<p>Welcome back! Classes for <strong>${esc(courseTitle)}</strong> (${esc(cohortName)}) resume on <strong>${resumeLine}</strong>.</p>`
        : `<p>A quick schedule note for <strong>${esc(courseTitle)}</strong> (${esc(cohortName)}):</p>
        <p style="font-weight:bold;margin-top:24px;">🗓️ NO CLASS — ${esc(info.reason)}:</p>
        <p>${listDays(info.skipped)}</p>
        <p style="font-weight:bold;margin-top:24px;">✅ CLASSES RESUME:</p>
        <p>${resumeLine}</p>`;

    const html = `
    <meta charset="UTF-8">
    <div style="${BASE_STYLE}">
        <p>Hi ${esc(firstNameOf(fullName))},</p>
        ${intro}
        ${link}
        ${advice}
        ${pendingHtml}
        ${kind === 'announce' ? `<p style="margin-top:24px;">The rest of the schedule moves with it — your final class is now <strong>${fmtDay(info.finalClass, { year: true })}</strong>. Due dates and class materials in your portal already follow the new dates, and your calendar invite has been updated.</p>` : ''}
        <p>Portal: <a href="${esc(portalUrl)}/dashboard.html">${esc(portalUrl)}/dashboard.html</a></p>
        <p>Questions? Just reply to this email.</p>
        <p style="margin-top:24px;">Best regards,</p>
        <p style="margin:0;"><strong>Christopher Lloyd Magno</strong><br>Founder, CL Magno I.T. Solutions</p>
        <p style="margin-top:8px;color:#555;">0918-685-1819<br>02 8654 2970</p>
    </div>`;
    return { subject, html };
}

// Build (and optionally send) a break email for everyone on the active roster.
// dryRun -> returns the rendered emails without sending (admin preview).
async function sendBreakNotice(sql, cohortId, breakId, kind, { dryRun = false, mailer = sendMail, now = new Date() } = {}) {
    const [cohort] = await sql`
        select co.id, co.name, co.course_id, co.start_date, co.schedule_type, co.duration_weeks, co.meet_link, c.title as course_title
        from cohorts co join courses c on c.id = co.course_id where co.id = ${cohortId}
    `;
    if (!cohort) throw new Error('Cohort not found.');
    await withBreaks(sql, cohort);
    const brk = cohort.breaks.find((b) => b.id === breakId);
    if (!brk) throw new Error('Break not found.');
    const info = describeBreak(cohort, brk);
    if (!info.skipped.length) throw new Error('No class days fall in this break.');

    const roster = await sql`
        select u.id, u.full_name, u.email
        from cohort_enrollments ce join users u on u.id = ce.user_id
        where ce.cohort_id = ${cohortId} and ce.status = 'active' and u.deactivated_at is null
        order by u.full_name
    `;
    const activities = await sql`select id, title, week from activities where course_id = ${cohort.course_id} order by position`;
    const subs = await sql`select user_id, activity_id, status from submissions where cohort_id = ${cohortId}`;
    const portalUrl = process.env.PORTAL_URL || 'https://portal.clmits.com';
    const today = todayManila(now);
    const beforeWeek = info.resumes ? info.resumes.week : Infinity;

    const results = [];
    for (const person of roster) {
        const pending = pendingFor(activities, subs.filter((x) => x.user_id === person.id), cohort, beforeWeek);
        const email = breakEmail({
            kind, fullName: person.full_name, courseTitle: cohort.course_title, cohortName: cohort.name,
            scheduleType: cohort.schedule_type, info, pending, meetLink: cohort.meet_link, portalUrl, today
        });
        if (dryRun) { results.push({ email: person.email, ...email }); continue; }
        try {
            await mailer({ to: person.email, subject: email.subject, html: email.html });
            results.push({ email: person.email, sent: true });
        } catch (err) {
            results.push({ email: person.email, sent: false, error: err.message });
        }
    }
    if (!dryRun && results.some((x) => x.sent)) {
        if (kind === 'announce') await sql`update cohort_breaks set announced_at = now() where id = ${breakId}`;
        else await sql`update cohort_breaks set resume_reminded_at = now() where id = ${breakId}`;
    }
    return { info, results };
}

module.exports = { sendBreakNotice, breakEmail, describeBreak, pendingFor, fmtDay };
