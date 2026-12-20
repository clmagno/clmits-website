const { getDb } = require('./_lib/db');
const { getSessionUser } = require('./_lib/auth');
const { requireRole } = require('./_lib/roles');
const { syncClassAccessQuietly } = require('./_lib/classAccess');

const json = (statusCode, data) => ({ statusCode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });

// Deactivate / restore a student everywhere (reversible; nothing is deleted).
//   POST { userId, action: 'deactivate', reason? }
//     - can't sign in any more
//     - removed from every active cohort (enrollments flagged so Restore can bring them back);
//       calendar invite + Drive viewer access are revoked right away
//     - open password-reset requests are closed
//     - hidden from admin lists and counts (Students "Show inactive" shows them)
//   POST { userId, action: 'restore' } -> undoes exactly that
//   POST { userId, action: 'delete', confirmEmail } -> permanent, deactivated students only;
//     payments are kept (detached, payer_email), the email goes to removed_students
exports.handler = async (event) => {
    if (event.httpMethod !== 'POST') return json(405, { error: 'Method Not Allowed' });
    const sessionUser = getSessionUser(event);
    const auth = await requireRole(sessionUser, ['admin']);
    if (!auth.ok) return json(auth.statusCode, { error: auth.error });

    let body;
    try { body = JSON.parse(event.body || '{}'); } catch (err) { return json(400, { error: 'Invalid request body' }); }
    const sql = getDb();
    const [user] = await sql`select id, email, full_name, role, deactivated_at, deactivated_reason from users where id = ${String(body.userId || '')}`;
    if (!user) return json(404, { error: 'Student not found.' });
    if (user.id === sessionUser.id) return json(400, { error: "You can't deactivate your own account." });
    if (user.role !== 'student') return json(400, { error: 'Only student accounts can be deactivated here. Change admins and instructors in Manage Users.' });

    let cohorts = [];
    if (body.action === 'deactivate') {
        if (user.deactivated_at) return json(200, { ok: true, already: true });
        const reason = body.reason ? String(body.reason).trim().slice(0, 300) : null;
        await sql`update users set deactivated_at = now(), deactivated_reason = ${reason} where id = ${user.id}`;
        cohorts = await sql`
            update cohort_enrollments set status = 'removed', paused_by_deactivation = true
            where user_id = ${user.id} and status = 'active'
            returning cohort_id
        `;
        await sql`update password_reset_requests set status = 'dismissed', handled_by = ${sessionUser.id}, handled_at = now() where user_id = ${user.id} and status = 'pending'`;
    } else if (body.action === 'restore') {
        await sql`update users set deactivated_at = null, deactivated_reason = null where id = ${user.id}`;
        cohorts = await sql`
            update cohort_enrollments set status = 'active', paused_by_deactivation = false
            where user_id = ${user.id} and paused_by_deactivation
            returning cohort_id
        `;
    } else if (body.action === 'delete') {
        // Permanent. Only for students already deactivated (their cohort, calendar
        // and Drive access was revoked then), and only with their email typed back.
        if (!user.deactivated_at) return json(400, { error: 'Deactivate the student first, then delete.' });
        if (String(body.confirmEmail || '').trim().toLowerCase() !== user.email.toLowerCase()) {
            return json(400, { error: "The email you typed doesn't match this student." });
        }
        await sql`update payments set payer_email = coalesce(payer_email, ${user.email}) where user_id = ${user.id}`;
        await sql`
            insert into removed_students (email, full_name, reason, deleted_by)
            values (lower(${user.email}), ${user.full_name}, ${user.deactivated_reason}, ${sessionUser.id})
            on conflict (email) do update set full_name = excluded.full_name, reason = excluded.reason,
                deleted_at = now(), deleted_by = excluded.deleted_by
        `;
        // Learning data (progress, quiz attempts, enrollments, comments, submissions) cascades;
        // payments stay (user_id set null), reviews stay anonymous.
        const everIn = await sql`select cohort_id from cohort_enrollments where user_id = ${user.id}`;
        await sql`delete from users where id = ${user.id}`;
        // Grants are tracked by email, so a re-sync revokes anything still left over.
        for (const c of everIn) await syncClassAccessQuietly(sql, c.cohort_id);
        return json(200, { ok: true, deleted: true });
    } else {
        return json(400, { error: 'Unknown action.' });
    }

    // Calendar invite + Drive access follow the roster (no-op if Google isn't connected).
    for (const c of cohorts) await syncClassAccessQuietly(sql, c.cohort_id);
    return json(200, { ok: true, cohorts: cohorts.length });
};
