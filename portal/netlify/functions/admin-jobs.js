const crypto = require('crypto');
const { getDb } = require('./_lib/db');
const { getSessionUser } = require('./_lib/auth');
const { requireRole } = require('./_lib/roles');
const { ingestJobs } = require('./_lib/jobIngest');
const { extractSkills, SKILLS, PH_FRIENDLY } = require('./_lib/jobSkills');
const { autoRecommended } = require('./_lib/jobPicks');

// Admin-only Job Hunt management (admin/jobs.html).
//   GET                                   -> { jobs, lastRefreshed, skills }
//   POST { action: 'refresh' }            -> run the importer now, returns its report
//   POST { action: 'add', title, company, location, url, description, skills, featured }
//        -- a job found elsewhere (JobStreet, LinkedIn, a referral); skills
//           are detected from the text when left blank
//   PATCH { id, hidden?, featured? }
//   DELETE ?id=...  (manual jobs only; imported ones are hidden instead)
const json = (statusCode, data) => ({ statusCode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });

exports.handler = async (event) => {
    const sessionUser = getSessionUser(event);
    const auth = await requireRole(sessionUser, ['admin']);
    if (!auth.ok) return json(auth.statusCode, { error: auth.error });

    const sql = getDb();
    const qs = event.queryStringParameters || {};

    if (event.httpMethod === 'GET') {
        const jobs = await sql`
            select id, source, title, company, location, url, skills, ph_friendly, featured, hidden, active, posted_at, fetched_at
            from jobs
            order by featured desc, (source = 'manual') desc, posted_at desc nulls last
            limit 500
        `;
        const [{ last }] = await sql`select max(fetched_at) as last from jobs where source <> 'manual'`;
        const auto = autoRecommended(jobs.filter((j) => !j.hidden && (j.active || j.source === 'manual')));
        return json(200, { jobs: jobs.map((j) => ({ ...j, auto_featured: auto.has(j.id) })), lastRefreshed: last, skills: SKILLS });
    }

    if (event.httpMethod === 'DELETE') {
        const [row] = await sql`delete from jobs where id = ${qs.id || null} and source = 'manual' returning id`;
        if (!row) return json(400, { error: 'Only jobs you added by hand can be deleted — hide imported ones instead.' });
        return json(200, { ok: true });
    }

    let body;
    try {
        body = JSON.parse(event.body || '{}');
    } catch (err) {
        return json(400, { error: 'Invalid request body' });
    }

    if (event.httpMethod === 'PATCH') {
        const id = String(body.id || '');
        const [row] = await sql`
            update jobs
            set hidden = coalesce(${typeof body.hidden === 'boolean' ? body.hidden : null}::boolean, hidden),
                featured = coalesce(${typeof body.featured === 'boolean' ? body.featured : null}::boolean, featured)
            where id = ${id}
            returning id, hidden, featured
        `;
        if (!row) return json(404, { error: 'Job not found.' });
        return json(200, { ok: true, job: row });
    }

    if (event.httpMethod === 'POST' && body.action === 'refresh') {
        const report = await ingestJobs(sql);
        return json(200, { ok: true, report });
    }

    if (event.httpMethod === 'POST' && body.action === 'add') {
        const title = String(body.title || '').trim().slice(0, 300);
        const company = String(body.company || '').trim().slice(0, 200) || null;
        const location = String(body.location || '').trim().slice(0, 300) || null;
        const description = String(body.description || '').trim().slice(0, 1500) || null;
        let url;
        try {
            url = new URL(String(body.url || '').trim());
        } catch (err) {
            return json(400, { error: 'Paste the full link to the job posting.' });
        }
        if (!title) return json(400, { error: 'Job title is required.' });
        if (url.protocol !== 'https:' && url.protocol !== 'http:') return json(400, { error: 'The link should start with https://' });

        // Typed skills are kept only if they're known names, so they can match.
        const typed = String(body.skills || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
        const skills = typed.length
            ? SKILLS.filter((s) => typed.includes(s.toLowerCase()))
            : extractSkills(`${title}\n${description || ''}`);

        const [row] = await sql`
            insert into jobs (source, external_id, title, company, location, url, description, skills,
                              ph_friendly, featured, posted_at)
            values ('manual', ${crypto.randomUUID()}, ${title}, ${company}, ${location}, ${url.toString()},
                    ${description}, ${skills}, ${PH_FRIENDLY.test(location || '') || !location},
                    ${Boolean(body.featured)}, now())
            returning id, skills
        `;
        return json(201, { ok: true, id: row.id, skills: row.skills });
    }

    return json(405, { error: 'Method Not Allowed' });
};
