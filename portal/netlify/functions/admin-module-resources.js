const { getDb } = require('./_lib/db');
const { getSessionUser } = require('./_lib/auth');
const { requireRole } = require('./_lib/roles');
const { MAX_RESOURCE_BYTES, contentTypeFor } = require('./_lib/moduleAccess');

// Module files for the course editor (Contents -> course -> module -> Files).
//   GET    ?moduleId=...                                   -> { resources }
//   POST   { moduleId, kind, title, filename, dataBase64 }  -- upload a file
//   POST   { moduleId, kind: 'link', title, url }           -- add a link
//   PATCH  { id, title?, direction?: 'up'|'down' }          -- rename / reorder
//   DELETE ?id=...
const KINDS = ['slides', 'sql', 'file', 'link'];
const json = (statusCode, data) => ({ statusCode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });

exports.handler = async (event) => {
    const auth = await requireRole(getSessionUser(event), ['admin', 'instructor']);
    if (!auth.ok) return json(auth.statusCode, { error: auth.error });

    const sql = getDb();
    const qs = event.queryStringParameters || {};

    if (event.httpMethod === 'GET') {
        const resources = await sql`
            select id, kind, title, filename, url, size_bytes, position
            from module_resources where module_id = ${qs.moduleId || null}
            order by position, created_at
        `;
        return json(200, { resources });
    }

    if (event.httpMethod === 'DELETE') {
        await sql`delete from module_resources where id = ${qs.id || null}`;
        return json(200, { ok: true });
    }

    let body;
    try {
        body = JSON.parse(event.body || '{}');
    } catch (err) {
        return json(400, { error: 'Invalid request body (the file may be too large).' });
    }

    if (event.httpMethod === 'PATCH') {
        const id = String(body.id || '');
        if (body.title !== undefined) {
            const title = String(body.title).trim().slice(0, 200);
            if (!title) return json(400, { error: 'Title is required.' });
            await sql`update module_resources set title = ${title} where id = ${id}`;
        }
        if (body.direction === 'up' || body.direction === 'down') {
            const [me] = await sql`select module_id from module_resources where id = ${id}`;
            if (!me) return json(404, { error: 'File not found.' });
            const list = await sql`select id from module_resources where module_id = ${me.module_id} order by position, created_at`;
            const ids = list.map((r) => r.id);
            const i = ids.indexOf(id);
            const j = body.direction === 'up' ? i - 1 : i + 1;
            if (j >= 0 && j < ids.length) [ids[i], ids[j]] = [ids[j], ids[i]];
            await sql.transaction(ids.map((rid, k) => sql`update module_resources set position = ${k + 1} where id = ${rid}`));
        }
        return json(200, { ok: true });
    }

    if (event.httpMethod === 'POST') {
        const moduleId = String(body.moduleId || '');
        const kind = String(body.kind || '');
        const title = String(body.title || '').trim().slice(0, 200);
        if (!KINDS.includes(kind)) return json(400, { error: 'Pick a type.' });
        if (!title) return json(400, { error: 'Title is required.' });
        const [mod] = await sql`select id from modules where id = ${moduleId}`;
        if (!mod) return json(404, { error: 'Module not found.' });
        const [{ next }] = await sql`select coalesce(max(position), 0) + 1 as next from module_resources where module_id = ${moduleId}`;

        if (kind === 'link') {
            let url;
            try { url = new URL(String(body.url || '').trim()); } catch (err) { return json(400, { error: 'Paste a full link starting with https://' }); }
            if (url.protocol !== 'https:' && url.protocol !== 'http:') return json(400, { error: 'The link should start with https://' });
            const [row] = await sql`
                insert into module_resources (module_id, position, kind, title, url)
                values (${moduleId}, ${next}, 'link', ${title}, ${url.toString()})
                returning id`;
            return json(201, { id: row.id });
        }

        const filename = String(body.filename || '').trim().replace(/[\\/]/g, '_').slice(0, 200);
        const data = String(body.dataBase64 || '');
        if (!filename || !data) return json(400, { error: 'Choose a file to upload.' });
        if (!/^[A-Za-z0-9+/=]+$/.test(data)) return json(400, { error: 'The file could not be read.' });
        const size = Math.floor((data.length * 3) / 4);
        if (size > MAX_RESOURCE_BYTES) return json(400, { error: 'Files can be up to 4 MB. For bigger files (videos, large PDFs), upload to Google Drive or YouTube and add a link instead.' });
        const [row] = await sql`
            insert into module_resources (module_id, position, kind, title, filename, content_type, data_base64, size_bytes)
            values (${moduleId}, ${next}, ${kind}, ${title}, ${filename}, ${contentTypeFor(filename, kind)}, ${data}, ${size})
            returning id`;
        return json(201, { id: row.id });
    }

    return json(405, { error: 'Method Not Allowed' });
};
