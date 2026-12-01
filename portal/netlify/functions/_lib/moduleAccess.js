// Who can open a course module (its reading, quiz, and attached files).
// Same rule course-content.js has always applied: free-preview modules are
// open to everyone; the rest need an active subscription for a subscription
// course, or just a sign-in otherwise. Admins and instructors always can.

async function canOpenModule(sql, sessionUser, moduleRow) {
    if (moduleRow.is_free_preview) return true;
    if (!sessionUser) return false;
    const [me] = await sql`select role, subscription_until from users where id = ${sessionUser.id}`;
    if (!me) return false;
    if (me.role === 'admin' || me.role === 'instructor') return true;
    if (!moduleRow.requires_subscription) return true;
    return Boolean(me.subscription_until && new Date(me.subscription_until) > new Date());
}

const MAX_RESOURCE_BYTES = 4 * 1024 * 1024;

// Content type to store/serve for an uploaded file, from its name.
function contentTypeFor(filename, kind) {
    const ext = String(filename || '').toLowerCase().split('.').pop();
    const map = {
        html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8',
        sql: 'text/plain; charset=utf-8', txt: 'text/plain; charset=utf-8', md: 'text/markdown; charset=utf-8',
        csv: 'text/csv; charset=utf-8', py: 'text/plain; charset=utf-8', ipynb: 'application/json',
        json: 'application/json', pdf: 'application/pdf', zip: 'application/zip',
        png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
        pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    };
    return map[ext] || (kind === 'sql' ? 'text/plain; charset=utf-8' : 'application/octet-stream');
}

module.exports = { canOpenModule, MAX_RESOURCE_BYTES, contentTypeFor };
