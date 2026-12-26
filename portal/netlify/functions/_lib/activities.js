// Shared rules for graded activities and submissions (migration 019).

// An activity for week N is due the day before week N+1's class (see
// _lib/schedule.js). Breaks push it out: with no class Dec 19 - Jan 2, the
// Week 2 project is due Jan 8, the day before class resumes.
// cohort: { start_date, schedule_type, duration_weeks, breaks }.
const { dueDate } = require('./schedule');

// Accepts any http(s) link -- most will be GitHub repos, but a Week 8
// dashboard may live on Looker Studio, a notebook on Colab, etc.
function normalizeUrl(raw) {
    const value = String(raw || '').trim();
    if (!value) return { error: 'Please paste the link to your work.' };
    let url;
    try {
        url = new URL(value);
    } catch (err) {
        return { error: 'That doesn’t look like a link. It should start with https://' };
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
        return { error: 'The link should start with https://' };
    }
    return { url: url.toString().slice(0, 500) };
}

// Overall grade across graded work only: sum of scores / sum of max points.
function gradeSummary(activities, submissions) {
    const byActivity = new Map(activities.map((a) => [a.id, a]));
    let earned = 0;
    let possible = 0;
    for (const s of submissions) {
        const a = byActivity.get(s.activity_id);
        if (a && s.status === 'graded' && s.score != null) {
            earned += s.score;
            possible += a.max_points;
        }
    }
    return {
        total: activities.length,
        submitted: submissions.length,
        graded: submissions.filter((s) => s.status === 'graded').length,
        percent: possible ? Math.round((earned / possible) * 1000) / 10 : null
    };
}

module.exports = { dueDate, normalizeUrl, gradeSummary };
