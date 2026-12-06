const { getDb } = require('./_lib/db');
const { syncCohort } = require('./_lib/driveSync');

// Hourly (netlify.toml): sync every cohort that has a Drive folder set and is
// still running (or finished less than 60 days ago, for late uploads).
exports.handler = async () => {
    const sql = getDb();
    const cohorts = await sql`
        select id, name, start_date, sync_folder_id from cohorts
        where sync_folder_id is not null
          and (completed_on is null or completed_on > now() - interval '60 days')
    `;
    for (const c of cohorts) {
        const r = await syncCohort(sql, c);
        console.log(`Drive sync ${c.name}:`, r.ok ? `+${r.added} -${r.removed} (${r.total} files)` : r.error);
    }
    return { statusCode: 200, body: `synced ${cohorts.length} cohort(s)` };
};
