const { getDb } = require('./_lib/db');
const { getSessionUser } = require('./_lib/auth');
const { canOpenModule } = require('./_lib/moduleAccess');

// Serves one module file (?id=...) to someone who can open its module.
// Slide decks are HTML with their own scripts, so they're served under a
// sandbox CSP: the deck runs (arrow keys, presenter popup) but in an opaque
// origin with no access to the portal's cookies or API.
exports.handler = async (event) => {
    const id = (event.queryStringParameters || {}).id;
    if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return { statusCode: 400, body: 'Bad id' };

    const sql = getDb();
    const [r] = await sql`
        select r.kind, r.filename, r.content_type, r.data_base64, r.url,
               m.is_free_preview, c.id as course_id, c.requires_subscription, c.is_private
        from module_resources r
        join modules m on m.id = r.module_id
        join courses c on c.id = m.course_id
        where r.id = ${id}
    `;
    if (!r) return { statusCode: 404, body: 'Not found' };

    if (!(await canOpenModule(sql, getSessionUser(event), r))) {
        return { statusCode: 403, headers: { 'Content-Type': 'text/plain' }, body: 'Sign in with an account that has access to this module to open this file.' };
    }
    if (r.kind === 'link') return { statusCode: 302, headers: { Location: r.url }, body: '' };

    const type = r.content_type || 'application/octet-stream';
    const inline = /^text\/html|^application\/pdf|^image\//.test(type);
    const safeName = String(r.filename || 'file').replace(/["\r\n]/g, '');
    const headers = {
        'Content-Type': type,
        'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${safeName}"`,
        'Cache-Control': 'private, max-age=300',
        'X-Content-Type-Options': 'nosniff'
    };
    if (/^text\/html/.test(type)) {
        headers['Content-Security-Policy'] = 'sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads';
    }
    return { statusCode: 200, headers, body: r.data_base64, isBase64Encoded: true };
};
