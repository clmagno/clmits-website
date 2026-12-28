// Cohort-scoped staff access (migration 033).
// Admins can act on every cohort. Facilitators (users.role = 'instructor')
// only on the cohorts they're assigned to in cohort_facilitators.
const { requireRole } = require('./roles');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (v) => UUID.test(String(v || ''));

async function isFacilitatorOf(sql, userId, cohortId) {
    if (!isUuid(userId) || !isUuid(cohortId)) return false;
    const [row] = await sql`select 1 from cohort_facilitators where cohort_id = ${cohortId} and user_id = ${userId}`;
    return Boolean(row);
}

// For endpoints shared by admins and facilitators: checks the role, then the
// cohort. Returns { ok, role } or { ok: false, statusCode, error }.
async function requireCohortStaff(sql, sessionUser, cohortId) {
    const auth = await requireRole(sessionUser, ['admin', 'instructor']);
    if (!auth.ok) return auth;
    return cohortAllowed(sql, auth, sessionUser, cohortId);
}

// Same cohort check when the role was already verified.
async function cohortAllowed(sql, auth, sessionUser, cohortId) {
    if (auth.role === 'admin') return auth;
    if (await isFacilitatorOf(sql, sessionUser.id, cohortId)) return auth;
    return { ok: false, statusCode: 403, error: 'You are not a facilitator of this cohort.' };
}

async function facilitatorCohortIds(sql, userId) {
    const rows = await sql`select cohort_id from cohort_facilitators where user_id = ${userId}`;
    return rows.map((r) => r.cohort_id);
}

module.exports = { isUuid, isFacilitatorOf, requireCohortStaff, cohortAllowed, facilitatorCohortIds };
