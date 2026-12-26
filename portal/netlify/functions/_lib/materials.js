const { classDate: scheduleClassDate } = require('./schedule');
// Cohort class materials (migration 020).

const { toDateString } = require('./dates');

const KINDS = ['recording', 'slides', 'code', 'link'];

// The player URL for a recording, or null when it can't be embedded (then
// the dashboard shows it as a plain link). Strict on purpose: only YouTube
// and Google Drive hosts are ever put in an <iframe>.
function embedUrl(raw) {
    let url;
    try {
        url = new URL(raw);
    } catch (err) {
        return null;
    }
    const host = url.hostname.replace(/^www\.|^m\./, '');
    const id = (v) => (v && /^[A-Za-z0-9_-]{6,64}$/.test(v) ? v : null);

    if (host === 'youtu.be') {
        const v = id(url.pathname.slice(1));
        return v ? `https://www.youtube-nocookie.com/embed/${v}` : null;
    }
    if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
        const parts = url.pathname.split('/').filter(Boolean);
        const v = url.pathname === '/watch'
            ? id(url.searchParams.get('v'))
            : ['embed', 'live', 'shorts'].includes(parts[0]) ? id(parts[1]) : null;
        return v ? `https://www.youtube-nocookie.com/embed/${v}` : null;
    }
    if (host === 'drive.google.com') {
        const m = /^\/file\/d\/([^/]+)/.exec(url.pathname);
        const v = m ? id(m[1]) : id(url.searchParams.get('id'));
        return v ? `https://drive.google.com/file/d/${v}/preview` : null;
    }
    return null;
}

// Class date of week N: cohort start + 7*(N-1) days ('YYYY-MM-DD').
// First class of week N, skipping breaks. cohort: { start_date, schedule_type, duration_weeks, breaks }.
function classDate(cohort, week) {
    return scheduleClassDate(cohort, week);
}

function withEmbed(row) {
    return { ...row, embed_url: row.kind === 'recording' ? embedUrl(row.url) : null };
}

module.exports = { KINDS, embedUrl, classDate, withEmbed };
