// Pulls postings from public job APIs into the jobs table (migration 021).
// Both sources allow redisplay on the condition that the source is credited
// and "Apply" links to the original posting -- jobs.html does both.
//   Jobicy:   https://jobicy.com/api/jobs  (by industry; jobGeo per job)
//   Remotive: https://remotive.com/api/remote-jobs  (asks for <= 4 calls/day;
//             the free feed is a small, 24h-delayed sample)
// Each source is fetched independently: one failing doesn't stop the rest,
// and only sources that succeeded get their missing jobs marked inactive.

const { extractSkills, isRelevant, PH_FRIENDLY } = require('./jobSkills');

const UA = 'clmits-portal/1.0 (+https://clmits.com)';
const TIMEOUT_MS = 8000;

function htmlToText(html) {
    return String(html || '')
        .replace(/<(br|\/p|\/li|\/h\d)>/gi, '\n')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&[a-z]+;/gi, ' ')
        .replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
}

// Titles/company names sometimes arrive HTML-encoded ("hims &#038; hers").
function decodeEntities(str) {
    return String(str || '')
        .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
        .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
        .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'");
}

async function getJson(url) {
    const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
}

function toRow(source, j) {
    const fullText = `${j.title}\n${(j.tags || []).join(' ')}\n${j.text}`;
    const skills = extractSkills(fullText);
    return {
        source,
        external_id: String(j.id),
        title: decodeEntities(j.title).slice(0, 300),
        company: decodeEntities(j.company).trim().slice(0, 200) || null,
        location: (j.location || '').trim().slice(0, 300) || null,
        job_type: j.jobType || null,
        level: j.level || null,
        salary: j.salary || null,
        url: j.url,
        description: j.text.slice(0, 1500),
        skills,
        ph_friendly: PH_FRIENDLY.test(j.location || ''),
        posted_at: j.postedAt || null,
        relevant: isRelevant(j.title, skills)
    };
}

const SOURCES = {
    async jobicy() {
        const industries = ['data-science', 'dev', 'admin'];
        const seen = new Map();
        for (const industry of industries) {
            const data = await getJson(`https://jobicy.com/api/jobs?count=50&industry=${industry}`);
            for (const j of data.jobs || []) {
                if (seen.has(j.id)) continue;
                seen.set(j.id, toRow('jobicy', {
                    id: j.id, title: j.jobTitle, company: j.companyName, location: String(j.jobGeo || '').replace(/\s+/g, ' '),
                    jobType: (j.jobType || []).join(', '), level: j.jobLevel, url: j.url,
                    text: htmlToText(j.jobDescription || j.jobExcerpt), tags: j.jobIndustry, postedAt: j.pubDate,
                    salary: j.salaryMin ? `${j.salaryCurrency || ''} ${j.salaryMin}${j.salaryMax ? '–' + j.salaryMax : ''}`.trim() : null
                }));
            }
        }
        return [...seen.values()];
    },
    async remotive() {
        const data = await getJson('https://remotive.com/api/remote-jobs?limit=200');
        return (data.jobs || []).map((j) => toRow('remotive', {
            id: j.id, title: j.title, company: j.company_name, location: j.candidate_required_location,
            jobType: (j.job_type || '').replace(/_/g, ' '), url: j.url, text: htmlToText(j.description),
            tags: j.tags, postedAt: j.publication_date ? `${j.publication_date}Z` : null, salary: j.salary || null
        }));
    }
};

// Upserts relevant postings in one statement per source. Returns a
// per-source report: { source: { fetched, kept, error? } }.
async function ingestJobs(sql) {
    const report = {};
    for (const [source, fetcher] of Object.entries(SOURCES)) {
        try {
            // DB clock, not ours: rows refreshed below get fetched_at = now() > runStart.
            const [{ run_start: runStart }] = await sql`select now() as run_start`;
            const rows = await fetcher();
            const kept = rows.filter((r) => r.relevant && r.url && /^https?:\/\//.test(r.url));
            if (kept.length) {
                await sql`
                    insert into jobs (source, external_id, title, company, location, job_type, level, salary, url,
                                      description, skills, ph_friendly, posted_at, active, fetched_at)
                    select x.source, x.external_id, x.title, x.company, x.location, x.job_type, x.level, x.salary, x.url,
                           x.description, array(select jsonb_array_elements_text(x.skills)), x.ph_friendly, x.posted_at, true, now()
                    from jsonb_to_recordset(${JSON.stringify(kept)}::jsonb) as x(
                        source text, external_id text, title text, company text, location text, job_type text, level text,
                        salary text, url text, description text, skills jsonb, ph_friendly boolean, posted_at timestamptz)
                    on conflict (source, external_id) do update set
                        title = excluded.title, company = excluded.company, location = excluded.location,
                        job_type = excluded.job_type, level = excluded.level, salary = excluded.salary, url = excluded.url,
                        description = excluded.description, skills = excluded.skills, ph_friendly = excluded.ph_friendly,
                        posted_at = excluded.posted_at, active = true, fetched_at = now()
                `;
            }
            // Gone from the source's feed -> no longer listed.
            await sql`update jobs set active = false where source = ${source} and fetched_at < ${runStart} and active`;
            report[source] = { fetched: rows.length, kept: kept.length };
        } catch (err) {
            console.error(`Job source ${source} failed`, err);
            report[source] = { fetched: 0, kept: 0, error: err.message };
        }
    }
    // Housekeeping: drop imported postings that have been inactive a while.
    await sql`delete from jobs where source <> 'manual' and not active and fetched_at < now() - interval '30 days'`;
    return report;
}

module.exports = { ingestJobs, htmlToText, SOURCES };
