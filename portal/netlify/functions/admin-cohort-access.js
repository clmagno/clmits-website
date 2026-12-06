const { getDb } = require('./_lib/db');
const { getSessionUser } = require('./_lib/auth');
const { requireRole } = require('./_lib/roles');
const { getConnectedAccount } = require('./_lib/googleCalendar');
const { syncClassAccess, loadCohort, rosterEmails } = require('./_lib/classAccess');

const json = (statusCode, data) => ({ statusCode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });

// Calendar invites + Drive viewer access for a cohort (admin/cohorts.html → Materials).
//   GET  ?cohortId=...                           -> status
//   POST { cohortId, action: 'sync' }            -> sync guests + viewers now
//   POST { cohortId, action: 'create_event' }    -> create the class calendar series, then sync
exports.handler = async (event) => {
    const auth = await requireRole(getSessionUser(event), ['admin']);
    if (!auth.ok) return json(auth.statusCode, { error: auth.error });
    const sql = getDb();

    const status = async (id) => {
        const account = await getConnectedAccount();
        const [c] = await sql`select id, meet_link, google_calendar_event_id, sync_folder_id, access_synced_at, access_sync_error from cohorts where id = ${id}`;
        const grants = await sql`select email, drive_permission_id, error from cohort_access_grants where cohort_id = ${id} order by email`;
        return {
            googleConnected: Boolean(account),
            googleEmail: account ? account.connected_email : null,
            hasEvent: Boolean(c.google_calendar_event_id),
            meetLink: c.meet_link,
            hasFolder: Boolean(c.sync_folder_id),
            students: (await rosterEmails(sql, id)).length,
            driveViewers: grants.filter((g) => g.drive_permission_id).length,
            driveFailed: grants.filter((g) => !g.drive_permission_id && g.error).map((g) => ({ email: g.email, error: g.error })),
            syncedAt: c.access_synced_at,
            error: c.access_sync_error
        };
    };

    if (event.httpMethod === 'GET') {
        const id = String((event.queryStringParameters || {}).cohortId || '');
        const [exists] = await sql`select id from cohorts where id = ${id}`;
        if (!exists) return json(404, { error: 'Cohort not found.' });
        return json(200, await status(id));
    }
    if (event.httpMethod !== 'POST') return json(405, { error: 'Method Not Allowed' });

    let body;
    try { body = JSON.parse(event.body || '{}'); } catch (err) { return json(400, { error: 'Invalid request body' }); }
    const cohort = await loadCohort(sql, String(body.cohortId || ''));
    if (!cohort) return json(404, { error: 'Cohort not found.' });
    if (!['sync', 'create_event'].includes(body.action)) return json(400, { error: 'Unknown action.' });

    const result = await syncClassAccess(sql, cohort, { createEvent: body.action === 'create_event' });
    return json(200, { ...(await status(cohort.id)), result });
};
