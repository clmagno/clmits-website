const { getDb } = require('./_lib/db');
const { getSessionUser } = require('./_lib/auth');
const { isReleased, releaseAt } = require('./_lib/courseFiles');
const { withBreaks } = require('./_lib/schedule');

// View-only bootcamp content (course_week_files) for enrolled students, once unlocked.
//   GET ?id=...            -> the slides/book HTML, only inside the portal viewer's frame
//   GET ?id=...&format=json -> { title, filename, kind, text } for code/exercises/data
// Admins and instructors can open everything. Nothing here is sent as a download.
const text = (statusCode, body) => ({ statusCode, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }, body });
const json = (statusCode, data) => ({ statusCode, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store, private' }, body: JSON.stringify(data) });

// Added to every served deck/book: no print, no right-click, no save/print/view-source keys.
const GUARD = `<style>@media print{html,body{display:none!important}}</style>
<script>(function(){var b=function(e){e.preventDefault();};
document.addEventListener('contextmenu',b,true);document.addEventListener('dragstart',b,true);
document.addEventListener('keydown',function(e){var k=(e.key||'').toLowerCase();
if((e.ctrlKey||e.metaKey)&&(k==='s'||k==='p'||k==='u'))e.preventDefault();},true);})();</script>`;
// Decks open slides-first for learners: presenter script hidden (the Script button
// still shows it) and no Presenter pop-out (blocked in the viewer anyway).
const DECK_VIEW = `<style>#bPV{display:none!important}</style>
<script>document.addEventListener('DOMContentLoaded',function(){document.body.classList.add('noscript');});</script>`;

exports.handler = async (event) => {
    if (event.httpMethod !== 'GET') return text(405, 'Method Not Allowed');
    const sessionUser = getSessionUser(event);
    if (!sessionUser) return text(401, 'Please sign in to the portal.');
    const q = event.queryStringParameters || {};
    const sql = getDb();

    const [file] = await sql`
        select id, course_id, kind, title, filename, content_type, data_base64, release_week
        from course_week_files where id = ${String(q.id || '')}
    `;
    if (!file) return text(404, 'Not found.');

    const [me] = await sql`select role, full_name from users where id = ${sessionUser.id}`;
    const staff = me && ['admin', 'instructor'].includes(me.role);
    if (!staff) {
        const cohorts = await sql`
            select co.id, co.start_date, co.schedule_type, co.duration_weeks, co.completed_on, co.unlocked_through_week
            from cohort_enrollments ce join cohorts co on co.id = ce.cohort_id
            where ce.user_id = ${sessionUser.id} and ce.status = 'active' and co.course_id = ${file.course_id}
        `;
        if (!cohorts.length) return text(403, 'This content is for students of this bootcamp.');
        await withBreaks(sql, cohorts);
        if (!cohorts.some((c) => isReleased(c, file.release_week))) {
            const when = releaseAt(cohorts[0], file.release_week);
            return text(403, `This unlocks after the class on ${when.toLocaleDateString('en-PH', { timeZone: 'Asia/Manila', month: 'long', day: 'numeric' })}.`);
        }
    }

    if (q.format === 'meta') {
        return json(200, { title: file.title, filename: file.filename, kind: file.kind, html: /^text\/html/.test(file.content_type), viewer: me ? me.full_name : null, email: sessionUser.email });
    }
    const raw = Buffer.from(file.data_base64, 'base64').toString('utf8');
    if (q.format === 'json') {
        if (/^text\/html/.test(file.content_type)) return json(400, { error: 'Open this in the viewer.' });
        return json(200, { title: file.title, filename: file.filename, kind: file.kind, text: raw });
    }
    if (!/^text\/html/.test(file.content_type)) return text(400, 'Open this from Class Materials in the portal.');

    // Only inside the portal viewer: opened directly in a tab, it refuses.
    const dest = (event.headers && (event.headers['sec-fetch-dest'] || event.headers['Sec-Fetch-Dest'])) || '';
    if (dest && dest !== 'iframe') return text(403, 'Open this from Class Materials in the portal.');

    const inject = GUARD + (file.kind === 'slides' ? DECK_VIEW : '');
    const html = raw.includes('</head>') ? raw.replace('</head>', `${inject}</head>`) : inject + raw;
    return {
        statusCode: 200,
        headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Content-Disposition': 'inline',
            'Cache-Control': 'private, no-store',
            'X-Content-Type-Options': 'nosniff',
            // Runs its own scripts, but can't download, print, open pop-ups or navigate the portal.
            'Content-Security-Policy': "sandbox allow-scripts; frame-ancestors 'self'",
            'X-Frame-Options': 'SAMEORIGIN'
        },
        body: html
    };
};
