const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { getDb } = require('./_lib/db');
const { getSessionUser } = require('./_lib/auth');
const { requireRole } = require('./_lib/roles');
const { generateTempPassword } = require('./_lib/tempPassword');
const { courseAccessEmail, courseReminderEmail } = require('./_lib/emailTemplates');
const { sendMail } = require('./_lib/email');
const { isUuid } = require('./_lib/facilitators');

const json = (statusCode, data) => ({ statusCode, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store, private' }, body: JSON.stringify(data) });
const EMAIL_RE = /[A-Za-z0-9._%+'-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const MAX_ADD = 200;

// One learner per line: "email", "Full Name <email>", "email, Full Name" or
// "Full Name<TAB>email" (pasted from a spreadsheet).
function parseLines(text) {
    const out = [];
    for (const raw of String(text || '').split(/\r?\n|;/)) {
        const line = raw.trim();
        if (!line) continue;
        const m = EMAIL_RE.exec(line);
        if (!m) { out.push({ line, error: 'No email address on this line.' }); continue; }
        const email = m[0].toLowerCase();
        const name = line.replace(m[0], '').replace(/[<>"\t,]+/g, ' ').replace(/\s+/g, ' ').trim();
        out.push({ email, name: name || null });
    }
    return out;
}

// Admin only. Learners of a private course (courses.is_private, _lib/moduleAccess.js).
//   GET  ?slug                                   -> { course, learners }
//   POST { slug, action: 'add', lines }          -> adds them; creates accounts that don't exist yet. Sends NO email.
//   POST { slug, action: 'remove', userId }      -> removes access (progress and quiz scores are kept)
//   POST { slug, action: 'email', userIds?, note?, dryRun? }
//        -> "You're enrolled" email (courseAccessEmail). Learners who have never signed in
//           get a fresh temporary password in it; dryRun previews and changes nothing.
//   POST { slug, action: 'remind', userIds?, note?, dryRun? }
//        -> progress reminder (courseReminderEmail): each learner's next module and any
//           assignment returned for revision. Never changes passwords.
exports.handler = async (event) => {
    const sessionUser = getSessionUser(event);
    const auth = await requireRole(sessionUser, ['admin']);
    if (!auth.ok) return json(auth.statusCode, { error: auth.error });

    const sql = getDb();
    let body = {};
    if (event.httpMethod === 'POST') {
        try { body = JSON.parse(event.body || '{}'); } catch (err) { return json(400, { error: 'Invalid request body' }); }
    } else if (event.httpMethod !== 'GET') {
        return json(405, { error: 'Method Not Allowed' });
    }
    const slug = String((event.queryStringParameters || {}).slug || body.slug || '');
    const [course] = await sql`
        select c.id, c.slug, c.title, c.is_private, (select count(*)::int from modules m where m.course_id = c.id) as module_count
        from courses c where c.slug = ${slug}
    `;
    if (!course) return json(404, { error: 'Course not found.' });

    const loadLearners = () => sql`
        select u.id, u.email, u.full_name, u.role, u.last_seen_at, u.deactivated_at, e.created_at as enrolled_at,
               ab.full_name as added_by_name,
               (select count(*)::int from module_progress mp join modules m on m.id = mp.module_id
                 where mp.user_id = u.id and m.course_id = ${course.id}) as completed,
               (select count(distinct qa.quiz_id)::int from quiz_attempts qa join quizzes q on q.id = qa.quiz_id join modules m on m.id = q.module_id
                 where qa.user_id = u.id and m.course_id = ${course.id}) as quizzes_taken,
               (select round(avg(best.pct))::int from (
                    select max(qa.score::numeric / nullif(qa.total, 0) * 100) as pct
                    from quiz_attempts qa join quizzes q on q.id = qa.quiz_id join modules m on m.id = q.module_id
                    where qa.user_id = u.id and m.course_id = ${course.id} group by qa.quiz_id) best) as avg_best_pct,
               (select count(*)::int from submissions s join activities a on a.id = s.activity_id
                 where s.user_id = u.id and a.course_id = ${course.id} and s.cohort_id is null) as assignments_submitted,
               (select count(*)::int from submissions s join activities a on a.id = s.activity_id
                 where s.user_id = u.id and a.course_id = ${course.id} and s.cohort_id is null and s.status = 'graded') as assignments_accepted,
               (select count(*)::int from submissions s join activities a on a.id = s.activity_id
                 where s.user_id = u.id and a.course_id = ${course.id} and s.cohort_id is null and s.status = 'submitted') as assignments_waiting,
               (select count(*)::int from submissions s join activities a on a.id = s.activity_id
                 where s.user_id = u.id and a.course_id = ${course.id} and s.cohort_id is null and s.status = 'returned') as assignments_returned
        from enrollments e
        join users u on u.id = e.user_id
        left join users ab on ab.id = e.added_by
        where e.course_id = ${course.id}
        order by e.created_at desc, u.email
    `;

    if (event.httpMethod === 'GET') {
        return json(200, { course, learners: await loadLearners() });
    }

    if (!course.is_private) return json(400, { error: 'Learners are only managed for private courses.' });

    if (body.action === 'add') {
        const parsed = parseLines(Array.isArray(body.lines) ? body.lines.join('\n') : body.lines);
        if (!parsed.length) return json(400, { error: 'Paste at least one email address.' });
        if (parsed.length > MAX_ADD) return json(400, { error: `Add at most ${MAX_ADD} learners at a time.` });
        const added = [];
        const skipped = [];
        const seen = new Set();
        for (const p of parsed) {
            if (p.error) { skipped.push({ line: p.line, reason: p.error }); continue; }
            if (seen.has(p.email)) continue;
            seen.add(p.email);
            let [u] = await sql`select id, role, full_name, deactivated_at from users where lower(email) = ${p.email}`;
            if (u && (u.role === 'admin' || u.role === 'instructor')) {
                skipped.push({ line: p.email, reason: 'Staff account: already has access to every course.' });
                continue;
            }
            let created = false;
            if (!u) {
                // Random unusable password until the access email sets a temporary one.
                const hash = await bcrypt.hash(crypto.randomBytes(24).toString('base64url'), 10);
                [u] = await sql`
                    insert into users (email, password_hash, must_change_password, full_name)
                    values (${p.email}, ${hash}, true, ${p.name}) returning id, role, full_name, deactivated_at
                `;
                await sql`delete from removed_students where email = ${p.email}`;
                created = true;
            } else if (!u.full_name && p.name) {
                await sql`update users set full_name = ${p.name} where id = ${u.id}`;
            }
            const [row] = await sql`
                insert into enrollments (user_id, course_id, source, added_by)
                values (${u.id}, ${course.id}, 'admin', ${sessionUser.id})
                on conflict (user_id, course_id) do nothing
                returning user_id
            `;
            if (!row) { skipped.push({ line: p.email, reason: 'Already enrolled.' }); continue; }
            added.push({ email: p.email, created, inactive: Boolean(u.deactivated_at) });
        }
        return json(200, { added, skipped, learners: await loadLearners() });
    }

    if (body.action === 'remove') {
        if (!isUuid(body.userId)) return json(400, { error: 'Missing userId.' });
        await sql`delete from enrollments where course_id = ${course.id} and user_id = ${body.userId}`;
        return json(200, { ok: true, learners: await loadLearners() });
    }

    if (body.action === 'email') {
        const ids = Array.isArray(body.userIds) ? body.userIds.filter(isUuid) : null;
        const note = String(body.note || '').trim().slice(0, 2000);
        const portalUrl = process.env.PORTAL_URL || 'https://portal.clmits.com';
        const all = await sql`
            select u.id, u.email, u.full_name, u.last_seen_at
            from enrollments e join users u on u.id = e.user_id
            where e.course_id = ${course.id} and u.deactivated_at is null and u.role = 'student'
            order by u.email
        `;
        const recipients = ids ? all.filter((u) => ids.includes(u.id)) : all;
        const build = (u, tempPassword) => courseAccessEmail({
            fullName: u.full_name, email: u.email, tempPassword,
            courseTitle: course.title, courseSlug: course.slug, moduleCount: course.module_count, note, portalUrl
        });
        if (body.dryRun) {
            const fresh = recipients.find((u) => !u.last_seen_at);
            const returning = recipients.find((u) => u.last_seen_at);
            return json(200, {
                recipients: recipients.map((u) => ({ email: u.email, name: u.full_name, newPassword: !u.last_seen_at })),
                sample: fresh ? build(fresh, '(generated for each learner)') : returning ? build(returning, null) : null,
                sampleReturning: fresh && returning ? build(returning, null) : null
            });
        }
        const results = [];
        for (const u of recipients) {
            try {
                let tempPassword = null;
                if (!u.last_seen_at) {
                    tempPassword = generateTempPassword();
                    await sql`update users set password_hash = ${await bcrypt.hash(tempPassword, 10)}, must_change_password = true where id = ${u.id}`;
                }
                const { subject, html } = build(u, tempPassword);
                await sendMail({ to: u.email, subject, html });
                results.push({ email: u.email, sent: true });
            } catch (err) {
                results.push({ email: u.email, sent: false, error: err.message });
            }
        }
        return json(200, { results, sent: results.filter((r) => r.sent).length, of: results.length });
    }

    if (body.action === 'remind') {
        const ids = Array.isArray(body.userIds) ? body.userIds.filter(isUuid) : null;
        const note = String(body.note || '').trim().slice(0, 2000);
        const portalUrl = process.env.PORTAL_URL || 'https://portal.clmits.com';
        const all = await sql`
            select u.id, u.email, u.full_name, u.last_seen_at
            from enrollments e join users u on u.id = e.user_id
            where e.course_id = ${course.id} and u.deactivated_at is null and u.role = 'student'
            order by u.email
        `;
        const recipients = ids ? all.filter((u) => ids.includes(u.id)) : all;
        const modules = await sql`select id, position, title from modules where course_id = ${course.id} order by position`;
        const done = recipients.length ? await sql`
            select mp.user_id, mp.module_id from module_progress mp join modules m on m.id = mp.module_id
            where m.course_id = ${course.id}
        ` : [];
        const returnedRows = recipients.length ? await sql`
            select s.user_id, m.position, m.title from submissions s
            join activities a on a.id = s.activity_id join modules m on m.id = a.module_id
            where a.course_id = ${course.id} and s.cohort_id is null and s.status = 'returned'
            order by m.position
        ` : [];
        // The reminder says what each learner's next step is: the first module
        // they haven't completed, plus any assignment returned for revision.
        const plan = (u) => {
            const mine = new Set(done.filter((d) => d.user_id === u.id).map((d) => d.module_id));
            const next = modules.find((m) => !mine.has(m.id)) || null;
            return {
                completed: mine.size,
                next: next && { position: next.position, title: next.title },
                returned: returnedRows.filter((r) => r.user_id === u.id).map((r) => ({ position: r.position, title: r.title }))
            };
        };
        const build = (u) => courseReminderEmail({
            fullName: u.full_name, email: u.email, courseTitle: course.title, courseSlug: course.slug,
            moduleCount: course.module_count, signedIn: Boolean(u.last_seen_at), note, portalUrl, ...plan(u)
        });
        if (body.dryRun) {
            return json(200, {
                recipients: recipients.map((u) => {
                    const p = plan(u);
                    return { email: u.email, name: u.full_name, completed: p.completed, nextModule: p.next && p.next.position, returned: p.returned.length };
                }),
                sample: recipients.length ? build(recipients[0]) : null
            });
        }
        const results = [];
        for (const u of recipients) {
            try {
                const { subject, html } = build(u);
                await sendMail({ to: u.email, subject, html });
                results.push({ email: u.email, sent: true });
            } catch (err) {
                results.push({ email: u.email, sent: false, error: err.message });
            }
        }
        return json(200, { results, sent: results.filter((r) => r.sent).length, of: results.length });
    }

    return json(400, { error: 'Unknown action.' });
};
