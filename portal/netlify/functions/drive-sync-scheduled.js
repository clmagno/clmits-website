const { getDb } = require('./_lib/db');
const { syncCohort } = require('./_lib/driveSync');
const { syncClassAccess, loadCohort } = require('./_lib/classAccess');
const { getConnectedAccount } = require('./_lib/googleCalendar');

// Hourly (netlify.toml), for every cohort still running (or finished less than
// 60 days ago, for late uploads):
//   1. class access: calendar guests + Drive viewers = the active roster
//   2. materials: mirror the cohort's Drive sync folder
// Access goes first so students can already open whatever the sync adds.
exports.handler = async () => {
    const sql = getDb();
    const google = Boolean(await getConnectedAccount());
    const cohorts = await sql`
        select id, name from cohorts
        where (sync_folder_id is not null or google_calendar_event_id is not null)
          and (completed_on is null or completed_on > now() - interval '60 days')
    `;
    for (const { id, name } of cohorts) {
        const c = await loadCohort(sql, id);
        if (google) {
            const a = await syncClassAccess(sql, c);
            console.log(`Access ${name}:`, JSON.stringify(a));
        }
        if (c.sync_folder_id) {
            const r = await syncCohort(sql, c);
            console.log(`Materials ${name}:`, r.ok ? `+${r.added} -${r.removed} (${r.total} files)` : r.error);
        }
    }
    return { statusCode: 200, body: `synced ${cohorts.length} cohort(s)` };
};
