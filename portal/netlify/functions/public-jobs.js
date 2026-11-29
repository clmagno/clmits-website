const { getDb } = require('./_lib/db');
const { PROGRAMS, programsForJob } = require('./_lib/programSkills');
const { autoRecommended } = require('./_lib/jobPicks');

// Public job board for clmits.com/jobs.html (and the homepage teaser):
// current postings that use skills our bootcamps teach, each with the
// programs that would help land it. Same jobs as the portal's Job Hunt,
// minus anything hidden. Jobicy/Remotive postings must stay credited with a
// link to the original -- the page does both.
const ALLOWED_ORIGINS = ['https://clmits.com', 'https://www.clmits.com'];

exports.handler = async (event) => {
    const origin = (event.headers && (event.headers.origin || event.headers.Origin)) || '';
    const headers = {
        'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
        'Access-Control-Allow-Methods': 'GET, OPTIONS',
        'Content-Type': 'application/json',
        'Cache-Control': 'public, max-age=900'
    };
    if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers, body: '' };
    if (event.httpMethod !== 'GET') return { statusCode: 405, headers, body: JSON.stringify({ error: 'Method Not Allowed' }) };

    const sql = getDb();
    const rows = await sql`
        select id, source, title, company, location, job_type, level, salary, url, description,
               skills, ph_friendly, featured, posted_at
        from jobs
        where not hidden and (active or source = 'manual')
        order by featured desc, posted_at desc nulls last
        limit 300
    `;

    const auto = autoRecommended(rows);
    const jobs = rows
        .map((j) => ({
            id: j.id,
            source: j.source,
            title: j.title,
            company: j.company,
            location: j.location,
            jobType: j.job_type,
            level: j.level,
            salary: j.salary,
            url: j.url,
            excerpt: j.description ? j.description.replace(/\s+/g, ' ').slice(0, 260) : null,
            skills: j.skills,
            phFriendly: j.ph_friendly,
            featured: j.featured || auto.has(j.id),
            postedAt: j.posted_at,
            learnIn: programsForJob(j.skills)
        }))
        .filter((j) => j.learnIn.length)
        .sort((a, b) => b.featured - a.featured);

    return {
        statusCode: 200,
        headers,
        body: JSON.stringify({
            programs: PROGRAMS.map(({ slug, title }) => ({ slug, title })),
            jobs
        })
    };
};
