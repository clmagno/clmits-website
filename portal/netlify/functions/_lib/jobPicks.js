// Automatic "Recommended by CLMITS" picks, so an admin doesn't have to pin
// jobs by hand every day. Computed whenever jobs are read, from the same
// daily-refreshed rows, so the picks rotate as new postings arrive.
// Manual pins (jobs.featured) always stay recommended on top of these.
//
// Score: skills our bootcamps teach (+1 each), open to PH applicants (+4),
// posted in the last 3 days (+2) or 7 days (+1). A job needs 3+ taught
// skills, or 2+ and open to PH, to qualify; at most 2 picks per company.

const { PROGRAMS } = require('./programSkills');

const TAUGHT = new Set(PROGRAMS.flatMap((p) => p.skills));
const AUTO_PICKS = 6;
const DAY = 86400000;

function score(job, now) {
    const taught = job.skills.filter((s) => TAUGHT.has(s)).length;
    const ph = Boolean(job.ph_friendly);
    if (taught < 3 && !(ph && taught >= 2)) return null;
    const age = job.posted_at ? now - new Date(job.posted_at).getTime() : Infinity;
    return taught + (ph ? 4 : 0) + (age <= 3 * DAY ? 2 : age <= 7 * DAY ? 1 : 0);
}

// rows: visible jobs (snake_case, as selected). Returns the set of ids to
// auto-recommend (never includes already-pinned jobs).
function autoRecommended(rows, now = Date.now()) {
    const ranked = rows
        .filter((j) => !j.featured)
        .map((j) => ({ j, s: score(j, now) }))
        .filter((x) => x.s !== null)
        .sort((a, b) => (b.s - a.s) || (new Date(b.j.posted_at || 0) - new Date(a.j.posted_at || 0)));
    const picked = new Set();
    const perCompany = new Map();
    for (const { j } of ranked) {
        if (picked.size >= AUTO_PICKS) break;
        const key = (j.company || '').toLowerCase();
        if ((perCompany.get(key) || 0) >= 2) continue;
        perCompany.set(key, (perCompany.get(key) || 0) + 1);
        picked.add(j.id);
    }
    return picked;
}

module.exports = { autoRecommended, AUTO_PICKS };
