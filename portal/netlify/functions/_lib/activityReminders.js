const { sendMail } = require('./email');
const { firstNameOf } = require('./emailTemplates');
const { buildSchedule, dueDate, withBreaks, todayManila, addDays } = require('./schedule');
const { fmtDay } = require('./classNotices');

// Project reminders (migration 035). A student's pending work = projects from
// weeks whose class has already happened that they haven't submitted yet, or
// that came back for revision. One email lists all of it, overdue first.
//
// Automatic (daily 9 AM job, cohorts with auto_reminders on), per student:
//   due_soon -- a pending project is due in DUE_SOON_DAYS days
//   overdue  -- a project was due yesterday and is still pending
//   overdue  -- weekly nudge while anything stays overdue (OVERDUE_EVERY_DAYS)
// Never more than one email per student within MIN_GAP_DAYS -- a break email
// (it lists their pending projects too) counts. Every send is logged in activity_reminders.
const DUE_SOON_DAYS = 2;
const OVERDUE_EVERY_DAYS = 7;
const MIN_GAP_DAYS = 3;

const BASE_STYLE = 'font-family: Arial, Helvetica, sans-serif; font-size: 15px; line-height: 1.6; color: #111;';
const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const manilaYmd = (d) => new Date(new Date(d).getTime() + 8 * 3600 * 1000).toISOString().slice(0, 10);

// activities: [{id, title, week}], subs: this student's [{activity_id, status}]
function pendingItems(cohort, activities, subs, today) {
    const s = buildSchedule(cohort);
    const status = new Map(subs.map((x) => [x.activity_id, x.status]));
    return activities
        .filter((a) => a.week && s.weeks[a.week - 1] && s.weeks[a.week - 1].dates[0] <= today)
        .filter((a) => !status.has(a.id) || status.get(a.id) === 'returned')
        .map((a) => {
            const due = dueDate(cohort, a.week);
            return { id: a.id, title: a.title, week: a.week, due, returned: status.get(a.id) === 'returned', overdue: due < today };
        })
        .sort((a, b) => (a.overdue === b.overdue ? a.due.localeCompare(b.due) : a.overdue ? -1 : 1));
}

// What the daily job would send this student today, or null.
function autoKind(pending, lastSentYmd, today) {
    if (!pending.length) return null;
    if (lastSentYmd && lastSentYmd > addDays(today, -MIN_GAP_DAYS)) return null;
    if (pending.some((p) => !p.overdue && p.due === addDays(today, DUE_SOON_DAYS))) return 'due_soon';
    if (pending.some((p) => p.due === addDays(today, -1))) return 'overdue';
    if (pending.some((p) => p.overdue) && (!lastSentYmd || lastSentYmd <= addDays(today, -OVERDUE_EVERY_DAYS))) return 'overdue';
    return null;
}

function reminderEmail({ fullName, courseTitle, cohortName, pending, note, portalUrl, today }) {
    const overdue = pending.filter((p) => p.overdue);
    const subject = overdue.length
        ? `Reminder: ${pending.length} project${pending.length === 1 ? '' : 's'} to submit (${overdue.length} past due) — ${cohortName}`
        : `Reminder: ${pending.length === 1 ? `“${pending[0].title}” is` : `${pending.length} projects are`} due soon — ${cohortName}`;
    const when = (p) => p.overdue
        ? `<span style="color:#b91c1c;">was due ${fmtDay(p.due)}</span>, please submit as soon as you can`
        : p.due === today ? '<strong>due today</strong>' : `due <strong>${fmtDay(p.due)}</strong>`;
    const html = `
    <meta charset="UTF-8">
    <div style="${BASE_STYLE}">
        <p>Hi ${esc(firstNameOf(fullName))},</p>
        <p>A quick reminder from <strong>${esc(courseTitle)}</strong> (${esc(cohortName)}): ${pending.length === 1 ? 'this project is' : 'these projects are'} still waiting for your submission.</p>
        ${note ? `<p style="padding:12px 16px;border-left:4px solid #0f8ec2;background:#f0f9ff;">${esc(note).replace(/\r?\n/g, '<br>')}</p>` : ''}
        <ul style="padding-left:20px;">${pending.map((p) => `<li><strong>Week ${p.week}: ${esc(p.title)}</strong>, ${when(p)}${p.returned ? ' (sent back for revision: check the feedback in your portal)' : ''}</li>`).join('')}</ul>
        <p>Submit your project link from your portal: <a href="${esc(portalUrl)}/dashboard.html">${esc(portalUrl)}/dashboard.html</a></p>
        <p>Stuck on something? Reply to this email or bring it to class. We’re happy to help.</p>
        <p style="margin-top:24px;">Best regards,</p>
        <p style="margin:0;"><strong>Christopher Lloyd Magno</strong><br>Founder, CL Magno I.T. Solutions</p>
        <p style="margin-top:8px;color:#555;">0918-685-1819<br>02 8654 2970</p>
    </div>`;
    return { subject, html };
}

// Everyone on the active roster with their pending work and last reminder.
async function loadCohortPending(sql, cohortId, now = new Date()) {
    const [cohort] = await sql`
        select co.id, co.name, co.course_id, co.start_date, co.schedule_type, co.duration_weeks, co.completed_on,
               co.auto_reminders, c.title as course_title
        from cohorts co join courses c on c.id = co.course_id where co.id = ${cohortId}
    `;
    if (!cohort) return null;
    await withBreaks(sql, cohort);
    const today = todayManila(now);
    const roster = await sql`
        select u.id, u.full_name, u.email, u.last_seen_at
        from cohort_enrollments ce join users u on u.id = ce.user_id
        where ce.cohort_id = ${cohortId} and ce.status = 'active' and u.role = 'student' and u.deactivated_at is null
        order by u.full_name nulls last, u.email
    `;
    const activities = await sql`select id, title, week from activities where course_id = ${cohort.course_id} and week is not null order by position`;
    const subs = await sql`select user_id, activity_id, status from submissions where cohort_id = ${cohortId}`;
    const last = await sql`
        select distinct on (user_id) user_id, sent_at, kind from activity_reminders
        where cohort_id = ${cohortId} order by user_id, sent_at desc
    `;
    const students = roster.map((u) => {
        const l = last.find((x) => x.user_id === u.id);
        return {
            id: u.id, fullName: u.full_name, email: u.email, lastSeenAt: u.last_seen_at,
            pending: cohort.completed_on ? [] : pendingItems(cohort, activities, subs.filter((x) => x.user_id === u.id), today),
            lastReminder: l ? { at: l.sent_at, kind: l.kind } : null
        };
    });
    return { cohort, today, students };
}

// Send (or preview) reminders. userIds: only these students (default: all with
// pending work). kind: 'manual' | 'due_soon' | 'overdue'.
async function sendReminders(sql, cohortId, { userIds = null, kind = 'manual', note = null, dryRun = false, sentBy = null, mailer = sendMail, now = new Date(), loaded = null } = {}) {
    const data = loaded || await loadCohortPending(sql, cohortId, now);
    if (!data) throw new Error('Cohort not found.');
    const { cohort, today, students } = data;
    const portalUrl = process.env.PORTAL_URL || 'https://portal.clmits.com';
    const targets = students.filter((s) => s.pending.length && (!userIds || userIds.includes(s.id)));
    const results = [];
    for (const s of targets) {
        const email = reminderEmail({ fullName: s.fullName, courseTitle: cohort.course_title, cohortName: cohort.name, pending: s.pending, note, portalUrl, today });
        if (dryRun) { results.push({ email: s.email, pending: s.pending.length, ...email }); continue; }
        try {
            await mailer({ to: s.email, subject: email.subject, html: email.html });
            await sql`
                insert into activity_reminders (cohort_id, user_id, kind, activity_ids, sent_by)
                values (${cohort.id}, ${s.id}, ${kind}, ${s.pending.map((p) => p.id)}, ${sentBy})
            `;
            results.push({ email: s.email, sent: true, pending: s.pending.length });
        } catch (err) {
            results.push({ email: s.email, sent: false, error: err.message });
        }
    }
    return { results, skipped: students.length - targets.length };
}

// The daily job's part: one cohort, students the rules pick for today.
async function runAutoReminders(sql, cohortId, { now = new Date(), mailer = sendMail } = {}) {
    const data = await loadCohortPending(sql, cohortId, now);
    if (!data || data.cohort.completed_on || !data.cohort.auto_reminders) return { results: [] };
    const { today } = data;
    // The latest break email to the cohort counts as a reminder for everyone.
    const [b] = await sql`select max(greatest(coalesce(announced_at, 'epoch'), coalesce(resume_reminded_at, 'epoch'))) as at from cohort_breaks where cohort_id = ${cohortId}`;
    const breakYmd = b && b.at && new Date(b.at).getTime() > 0 ? manilaYmd(b.at) : null;
    const byKind = { due_soon: [], overdue: [] };
    for (const s of data.students) {
        const own = s.lastReminder ? manilaYmd(s.lastReminder.at) : null;
        const last = [own, breakYmd].filter(Boolean).sort().pop() || null;
        const k = autoKind(s.pending, last, today);
        if (k) byKind[k].push(s.id);
    }
    const results = [];
    for (const kind of ['due_soon', 'overdue']) {
        if (!byKind[kind].length) continue;
        const out = await sendReminders(sql, cohortId, { userIds: byKind[kind], kind, mailer, now, loaded: data });
        results.push(...out.results.map((r) => ({ ...r, kind })));
    }
    return { results };
}

module.exports = { MIN_GAP_DAYS, pendingItems, autoKind, reminderEmail, loadCohortPending, sendReminders, runAutoReminders, DUE_SOON_DAYS, OVERDUE_EVERY_DAYS };
