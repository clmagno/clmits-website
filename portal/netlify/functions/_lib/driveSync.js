const { toDateString } = require('./dates');
const { weekForDate, withBreaks } = require('./schedule');
const { getAccessToken, getConnectedAccount } = require('./googleCalendar');

// Mirrors a dedicated Google Drive folder into a cohort's class materials.
// Reads the folder with the connected Google account when there is one (works
// for PRIVATE folders; students get viewer access via classAccess.js), else with
// an API key (GOOGLE_API_KEY), which only works for link-shared folders.
// Nothing is written to Drive here.
//   - new files become materials (week from the class date, kind from the file type)
//   - files removed from the folder disappear from the portal
//   - existing materials are never edited, so titles/weeks fixed by hand stay
//   - files an admin deleted in the portal stay hidden (drive_sync_ignored)
const API = 'https://www.googleapis.com/drive/v3/files';
const FOLDER = 'application/vnd.google-apps.folder';
const MAX_DEPTH = 3;

function folderIdFrom(input) {
    const s = String(input || '').trim();
    if (!s) return null;
    const m = /\/folders\/([A-Za-z0-9_-]{10,})/.exec(s) || /[?&]id=([A-Za-z0-9_-]{10,})/.exec(s);
    if (m) return m[1];
    return /^[A-Za-z0-9_-]{10,}$/.test(s) ? s : null;
}

async function listChildren(folderId, auth) {
    const out = [];
    let pageToken = '';
    do {
        const params = new URLSearchParams({
            q: `'${folderId}' in parents and trashed = false`,
            fields: 'nextPageToken, files(id, name, mimeType, createdTime, webViewLink)',
            pageSize: '200',
            supportsAllDrives: 'true',
            includeItemsFromAllDrives: 'true'
        });
        if (auth.key) params.set('key', auth.key);
        if (pageToken) params.set('pageToken', pageToken);
        const res = await fetch(`${API}?${params}`, auth.token ? { headers: { Authorization: `Bearer ${auth.token}` } } : undefined);
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
            const msg = (json.error && json.error.message) || `HTTP ${res.status}`;
            const err = new Error(res.status === 404 || res.status === 403
                ? (auth.token
                    ? `Can't read the folder (${msg}). Make sure the connected Google account owns or can open it.`
                    : `Can't read the folder (${msg}). Connect Google on the Cohorts page (works with private folders), or share the folder as "Anyone with the link: Viewer" and set GOOGLE_API_KEY.`)
                : `Google Drive error: ${msg}`);
            err.statusCode = res.status;
            throw err;
        }
        out.push(...(json.files || []));
        pageToken = json.nextPageToken || '';
    } while (pageToken);
    return out;
}

// Every file under the folder (subfolders included, up to MAX_DEPTH levels).
async function listTree(folderId, auth, depth = 0) {
    const files = [];
    for (const f of await listChildren(folderId, auth)) {
        if (hiddenName(f.name)) continue; // _drafts, .git, ~$temp files: never for learners
        if (f.mimeType === FOLDER) {
            if (depth < MAX_DEPTH) files.push(...await listTree(f.id, auth, depth + 1));
        } else {
            files.push(f);
        }
    }
    return files;
}

// Only what learners need: recordings and documents. Loose source/support files
// (.js .css .py .sql .json .csv .sh ...) are skipped -- zip them, or add them by hand.
const hiddenName = (name) => /^[._~]/.test(String(name || ''));
const SLIDES = /^(application\/pdf|application\/vnd\.google-apps\.presentation|application\/vnd\.openxmlformats-officedocument\.presentationml\.presentation|application\/vnd\.ms-powerpoint)$/;
const DOCS = /^(application\/vnd\.google-apps\.(document|spreadsheet)|application\/vnd\.openxmlformats-officedocument\.(wordprocessingml\.document|spreadsheetml\.sheet)|application\/msword|application\/vnd\.ms-excel)$/;
const CODE_PACK = /\.(ipynb|zip)$/i;

// null = not synced.
function kindFor(f) {
    if (/^video\//.test(f.mimeType)) return 'recording';
    if (SLIDES.test(f.mimeType)) return 'slides';
    if (CODE_PACK.test(f.name) || /zip|x-ipynb/.test(f.mimeType)) return 'code';
    if (DOCS.test(f.mimeType)) return 'link';
    return null;
}

// When the class happened, as a Manila wall-clock time { ymd, hm }.
// Google Meet names recordings "<meeting> - 2026/12/05 12:55 PST - Recording"
// (PST here is Philippine time), which is the real start; otherwise use the
// upload time.
function whenFor(f) {
    const m = /(\d{4})\/(\d{2})\/(\d{2}) (\d{2}):(\d{2})/.exec(f.name);
    if (m) return { ymd: `${m[1]}-${m[2]}-${m[3]}`, hm: [Number(m[4]), Number(m[5])] };
    const manila = new Date(new Date(f.createdTime).getTime() + 8 * 3600 * 1000);
    return { ymd: manila.toISOString().slice(0, 10), hm: [manila.getUTCHours(), manila.getUTCMinutes()] };
}

// Recording date -> week, following the real class schedule (breaks skipped).
// schedCohort: { start_date, schedule_type, duration_weeks, breaks }.
function weekFor(ymd, schedCohort) {
    return weekForDate(schedCohort, ymd);
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function titleFor(f, kind, when) {
    if (kind === 'recording') {
        const [y, m, d] = when.ymd.split('-').map(Number);
        const dow = DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
        const [h, mi] = when.hm;
        const time = `${((h + 11) % 12) + 1}:${String(mi).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
        return `Session recording · ${dow}, ${MONTHS[m - 1]} ${d} · ${time}`;
    }
    return f.name.replace(/\.[A-Za-z0-9]{1,5}$/, '').slice(0, 200) || 'File';
}

function urlFor(f) {
    if (/^application\/vnd\.google-apps\./.test(f.mimeType) && f.webViewLink) return f.webViewLink;
    return `https://drive.google.com/file/d/${f.id}/view`;
}

async function driveAuth(key) {
    if (key !== undefined) return key ? { key } : null; // tests pass a key explicitly
    if (await getConnectedAccount()) return { token: await getAccessToken() };
    return process.env.GOOGLE_API_KEY ? { key: process.env.GOOGLE_API_KEY } : null;
}

// cohort: { id, start_date, sync_folder_id }. Returns { added, removed, total }.
async function syncCohort(sql, cohort, key) {
    try {
        if (!cohort.sync_folder_id) throw new Error('No sync folder set for this cohort.');
        const auth = await driveAuth(key);
        if (!auth) throw new Error('Connect Google on the Cohorts page (or set GOOGLE_API_KEY) so the portal can read the folder.');
        const files = (await listTree(cohort.sync_folder_id, auth)).filter((f) => kindFor(f));
        const ids = new Set(files.map((f) => f.id));
        const existing = await sql`select id, drive_file_id from cohort_materials where cohort_id = ${cohort.id} and drive_file_id is not null`;
        const [sched] = await sql`select id, start_date, schedule_type, duration_weeks from cohorts where id = ${cohort.id}`;
        await withBreaks(sql, sched);
        const ignored = new Set((await sql`select drive_file_id from drive_sync_ignored where cohort_id = ${cohort.id}`).map((r) => r.drive_file_id));
        const have = new Set(existing.map((r) => r.drive_file_id));

        let added = 0;
        for (const f of files) {
            if (have.has(f.id) || ignored.has(f.id)) continue;
            const kind = kindFor(f);
            const when = whenFor(f);
            await sql`
                insert into cohort_materials (cohort_id, week, kind, title, url, drive_file_id)
                values (${cohort.id}, ${weekFor(when.ymd, sched)}, ${kind}, ${titleFor(f, kind, when)}, ${urlFor(f)}, ${f.id})
                on conflict do nothing
            `;
            added += 1;
        }
        const gone = existing.filter((r) => !ids.has(r.drive_file_id));
        for (const r of gone) await sql`delete from cohort_materials where id = ${r.id}`;

        await sql`update cohorts set drive_synced_at = now(), drive_sync_error = null where id = ${cohort.id}`;
        return { ok: true, added, removed: gone.length, total: files.length };
    } catch (err) {
        await sql`update cohorts set drive_synced_at = now(), drive_sync_error = ${String(err.message).slice(0, 500)} where id = ${cohort.id}`;
        return { ok: false, error: err.message, added: 0, removed: 0 };
    }
}

module.exports = { syncCohort, folderIdFrom, kindFor, whenFor, weekFor, titleFor, urlFor };
