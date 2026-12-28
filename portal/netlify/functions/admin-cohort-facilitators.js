const bcrypt = require('bcryptjs');
const { getDb } = require('./_lib/db');
const { getSessionUser } = require('./_lib/auth');
const { requireRole } = require('./_lib/roles');
const { generateTempPassword } = require('./_lib/tempPassword');
const { syncClassAccessQuietly } = require('./_lib/classAccess');
const { isUuid } = require('./_lib/facilitators');

const json = (statusCode, data) => ({ statusCode, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store, private' }, body: JSON.stringify(data) });
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Admin-only. Who facilitates a cohort (migration 033). admin/cohorts.html → Facilitators.
// Facilitators are users with role 'instructor' and are never enrolled as students.
//   GET  ?cohortId                                   -> { facilitators, candidates }
//   POST { action: 'add', cohortId, email, fullName } -> assign (creates the account if new;
//                                                       returns a one-time tempPassword, no email is sent)
//   POST { action: 'remove', cohortId, userId }
// Both POSTs re-sync class access: facilitators join the Calendar invite and
// the Drive folder the same way students do, and leave them when removed.
exports.handler = async (event) => {
    const sessionUser = getSessionUser(event);
    const auth = await requireRole(sessionUser, ['admin']);
    if (!auth.ok) return json(auth.statusCode, { error: auth.error });
    const sql = getDb();

    const list = async (cohortId) => {
        const facilitators = await sql`
            select u.id, u.full_name, u.email, u.role, u.last_seen_at, u.must_change_password, cf.added_at
            from cohort_facilitators cf join users u on u.id = cf.user_id
            where cf.cohort_id = ${cohortId}
            order by u.full_name nulls last, u.email
        `;
        const candidates = await sql`
            select u.id, u.full_name, u.email, u.role
            from users u
            where u.role in ('instructor', 'admin') and u.deactivated_at is null
              and not exists (select 1 from cohort_facilitators cf where cf.cohort_id = ${cohortId} and cf.user_id = u.id)
            order by u.role desc, u.full_name nulls last, u.email
        `;
        return {
            facilitators: facilitators.map((f) => ({
                id: f.id, fullName: f.full_name, email: f.email, role: f.role,
                lastSeenAt: f.last_seen_at, mustChangePassword: f.must_change_password, addedAt: f.added_at
            })),
            candidates: candidates.map((c) => ({ id: c.id, fullName: c.full_name, email: c.email, role: c.role }))
        };
    };
    const loadCohort = async (id) => (isUuid(id) ? (await sql`select id, name from cohorts where id = ${id}`)[0] : null);

    if (event.httpMethod === 'GET') {
        const cohort = await loadCohort((event.queryStringParameters || {}).cohortId);
        if (!cohort) return json(404, { error: 'Cohort not found.' });
        return json(200, await list(cohort.id));
    }
    if (event.httpMethod !== 'POST') return json(405, { error: 'Method Not Allowed' });

    let body;
    try { body = JSON.parse(event.body || '{}'); } catch (err) { return json(400, { error: 'Invalid request body' }); }
    const cohort = await loadCohort(body.cohortId);
    if (!cohort) return json(404, { error: 'Cohort not found.' });

    if (body.action === 'remove') {
        if (!isUuid(body.userId)) return json(400, { error: 'Missing userId.' });
        await sql`delete from cohort_facilitators where cohort_id = ${cohort.id} and user_id = ${body.userId}`;
        await syncClassAccessQuietly(sql, cohort.id);
        return json(200, { removed: true, ...(await list(cohort.id)) });
    }
    if (body.action !== 'add') return json(400, { error: 'Unknown action.' });

    const email = String(body.email || '').trim().toLowerCase();
    const fullName = String(body.fullName || '').trim().slice(0, 200);
    if (!EMAIL_RE.test(email)) return json(400, { error: 'Enter a valid email.' });

    let tempPassword = null;
    let created = false;
    let [user] = await sql`select id, role, full_name, deactivated_at from users where email = ${email}`;
    if (user) {
        if (user.deactivated_at) return json(409, { error: 'That account is deactivated. Restore it on the Students page first.' });
        if (user.role === 'student') {
            // A student account becomes a facilitator only if it never studied
            // here -- otherwise their grades and certificates would be orphaned.
            const [enrolled] = await sql`
                select 1 where exists (select 1 from cohort_enrollments where user_id = ${user.id})
                            or exists (select 1 from payments where user_id = ${user.id})
            `;
            if (enrolled) {
                return json(409, { error: 'That email belongs to a student (enrolled or paid). Use a separate email for their facilitator account.' });
            }
            await sql`update users set role = 'instructor', full_name = coalesce(full_name, ${fullName || null}) where id = ${user.id}`;
        } else if (!user.full_name && fullName) {
            await sql`update users set full_name = ${fullName} where id = ${user.id}`;
        }
    } else {
        if (!fullName) return json(400, { error: 'New facilitator: enter their full name too.' });
        tempPassword = generateTempPassword();
        const passwordHash = await bcrypt.hash(tempPassword, 10);
        [user] = await sql`
            insert into users (email, password_hash, full_name, role, must_change_password)
            values (${email}, ${passwordHash}, ${fullName}, 'instructor', true)
            returning id
        `;
        await sql`delete from removed_students where email = lower(${email})`;
        created = true;
    }

    await sql`
        insert into cohort_facilitators (cohort_id, user_id, added_by)
        values (${cohort.id}, ${user.id}, ${sessionUser.id})
        on conflict do nothing
    `;
    const access = await syncClassAccessQuietly(sql, cohort.id);
    return json(200, { added: user.id, created, tempPassword, access, ...(await list(cohort.id)) });
};
