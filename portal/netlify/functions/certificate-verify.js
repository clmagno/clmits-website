const { getDb } = require('./_lib/db');
const { toDateString } = require('./_lib/dates');
const { normalizeCertNo } = require('./_lib/certificates');

// Public certificate check (verify.html?no=DEB202607001) -- lets employers
// confirm a certificate is real. Returns only what's printed on it.
exports.handler = async (event) => {
    const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300' };
    if (event.httpMethod !== 'GET') return { statusCode: 405, headers, body: JSON.stringify({ error: 'Method Not Allowed' }) };

    const { value: certNo, error } = normalizeCertNo((event.queryStringParameters || {}).no);
    if (error || !certNo) return { statusCode: 400, headers, body: JSON.stringify({ valid: false, error: 'Enter a certificate number.' }) };

    const sql = getDb();
    const [row] = await sql`
        select coalesce(nullif(ce.certificate_name, ''), u.full_name) as name,
               coalesce(nullif(co.certificate_title, ''), c.title) as title, co.name as cohort_name, co.completed_on
        from cohort_enrollments ce
        join cohorts co on co.id = ce.cohort_id
        join courses c on c.id = co.course_id
        join users u on u.id = ce.user_id
        where ce.certificate_no = ${certNo} and ce.status = 'active' and co.completed_on is not null
    `;
    if (!row) return { statusCode: 404, headers, body: JSON.stringify({ valid: false, certificateNo: certNo }) };
    return {
        statusCode: 200,
        headers,
        body: JSON.stringify({ valid: true, certificateNo: certNo, name: row.name, title: row.title, cohortName: row.cohort_name, completedOn: toDateString(row.completed_on) })
    };
};
