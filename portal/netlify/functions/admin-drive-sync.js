const { getDb } = require('./_lib/db');
const { getSessionUser } = require('./_lib/auth');
const { requireRole } = require('./_lib/roles');
const { syncCohort, folderIdFrom } = require('./_lib/driveSync');
const { getConnectedAccount } = require('./_lib/googleCalendar');
const { syncClassAccessQuietly, revokeFolderGrants } = require('./_lib/classAccess');
const { cohortAllowed } = require('./_lib/facilitators');

const json = (statusCode, data) => ({ statusCode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });

// Auto-sync of class materials from a Drive folder (admin/cohorts.html → Materials).
//   GET  ?cohortId=...                         -> { folderId, folderUrl, syncedAt, error, apiKeySet }
//   POST { cohortId, folderUrl }               -> save the folder (empty = stop syncing), then sync
//   POST { cohortId, action: 'sync' }          -> sync now
exports.handler = async (event) => {
    const sessionUser = getSessionUser(event);
    const auth = await requireRole(sessionUser, ['admin', 'instructor']);
    if (!auth.ok) return json(auth.statusCode, { error: auth.error });
    const sql = getDb();

    const googleConnected = Boolean(await getConnectedAccount());
    const status = (c) => ({
        folderId: c.sync_folder_id,
        folderUrl: c.sync_folder_id ? `https://drive.google.com/drive/folders/${c.sync_folder_id}` : null,
        syncedAt: c.drive_synced_at,
        error: c.drive_sync_error,
        apiKeySet: Boolean(process.env.GOOGLE_API_KEY),
        googleConnected
    });
    const load = async (id) => (await sql`select id, start_date, sync_folder_id, drive_synced_at, drive_sync_error from cohorts where id = ${id}`)[0];

    if (event.httpMethod === 'GET') {
        const c = await load(String((event.queryStringParameters || {}).cohortId || ''));
        if (!c) return json(404, { error: 'Cohort not found.' });
        const allowed = await cohortAllowed(sql, auth, sessionUser, c.id);
        if (!allowed.ok) return json(allowed.statusCode, { error: allowed.error });
        return json(200, status(c));
    }
    if (event.httpMethod !== 'POST') return json(405, { error: 'Method Not Allowed' });

    let body;
    try { body = JSON.parse(event.body || '{}'); } catch (err) { return json(400, { error: 'Invalid request body' }); }
    let c = await load(String(body.cohortId || ''));
    if (!c) return json(404, { error: 'Cohort not found.' });
    const allowed = await cohortAllowed(sql, auth, sessionUser, c.id);
    if (!allowed.ok) return json(allowed.statusCode, { error: allowed.error });

    if (body.action !== 'sync') {
        const raw = String(body.folderUrl || '').trim();
        const folderId = raw ? folderIdFrom(raw) : null;
        if (raw && !folderId) return json(400, { error: 'Paste a Google Drive folder link (https://drive.google.com/drive/folders/...).' });
        if (folderId !== c.sync_folder_id) {
            // Students lose access to the old folder before the new one is shared.
            try {
                await revokeFolderGrants(sql, c.id, c.sync_folder_id);
            } catch (err) {
                return json(502, { error: `Couldn't remove students' access to the previous folder, so the folder wasn't changed: ${err.message}` });
            }
        }
        await sql`update cohorts set sync_folder_id = ${folderId}, drive_sync_error = null where id = ${c.id}`;
        c = await load(c.id);
        if (!folderId) return json(200, { ...status(c), result: null });
    }

    if (!c.sync_folder_id) return json(400, { error: 'Set a Drive folder first.' });
    // Give enrolled students viewer access first, so whatever gets synced already plays.
    if (googleConnected) await syncClassAccessQuietly(sql, c.id);
    const result = await syncCohort(sql, c);
    return json(200, { ...status(await load(c.id)), result });
};
