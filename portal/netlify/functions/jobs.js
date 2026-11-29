const { getDb } = require('./_lib/db');
const { getSessionUser } = require('./_lib/auth');
const { studentSkills, matchJob } = require('./_lib/studentSkills');
const { autoRecommended } = require('./_lib/jobPicks');

// Job Hunt for any signed-in user (jobs.html). Each posting is scored
// against the user's own skill profile: what they've proven in graded work
// now, and what they'll have after their bootcamp track.
exports.handler = async (event) => {
    if (event.httpMethod !== 'GET') {
        return { statusCode: 405, body: 'Method Not Allowed' };
    }
    const sessionUser = getSessionUser(event);
    if (!sessionUser) {
        return { statusCode: 401, body: JSON.stringify({ error: 'Not signed in.' }) };
    }

    const sql = getDb();
    const profile = await studentSkills(sql, sessionUser.id);

    const rows = await sql`
        select id, source, title, company, location, job_type, level, salary, url, description,
               skills, ph_friendly, featured, posted_at
        from jobs
        where not hidden and (active or source = 'manual')
        order by featured desc, posted_at desc nulls last
        limit 300
    `;

    const auto = autoRecommended(rows);
    const jobs = rows.map((j) => ({ ...j, featured: j.featured || auto.has(j.id), match: matchJob(j.skills, profile) }));

    return {
        statusCode: 200,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store, private' },
        body: JSON.stringify({ profile, jobs })
    };
};
