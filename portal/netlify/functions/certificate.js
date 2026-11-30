const { getDb } = require('./_lib/db');
const { getSessionUser } = require('./_lib/auth');
const { toDateString } = require('./_lib/dates');
const { verifyUrl } = require('./_lib/certificates');

// Self-scoped: the signed-in student's own certificate for a completed
// cohort (certificate.html draws it on the template). ?cohortId optional --
// defaults to their most recent completed cohort that has a certificate.
exports.handler = async (event) => {
    if (event.httpMethod !== 'GET') return { statusCode: 405, body: 'Method Not Allowed' };
    const sessionUser = getSessionUser(event);
    if (!sessionUser) return { statusCode: 401, body: JSON.stringify({ error: 'Not signed in.' }) };

    const cohortId = (event.queryStringParameters || {}).cohortId || null;
    const sql = getDb();
    const [row] = await sql`
        select ce.certificate_no, coalesce(nullif(ce.certificate_name, ''), u.full_name) as name,
               co.id as cohort_id, co.name as cohort_name, co.completed_on, co.certificate_template,
               coalesce(nullif(co.certificate_title, ''), c.title) as title
        from cohort_enrollments ce
        join cohorts co on co.id = ce.cohort_id
        join courses c on c.id = co.course_id
        join users u on u.id = ce.user_id
        where ce.user_id = ${sessionUser.id} and ce.status = 'active'
          and co.completed_on is not null and ce.certificate_no is not null
          and (${cohortId}::uuid is null or co.id = ${cohortId}::uuid)
        order by co.completed_on desc
        limit 1
    `;
    if (!row) {
        return { statusCode: 404, body: JSON.stringify({ error: 'No certificate yet — it appears here once your batch is marked complete.' }) };
    }
    if (!row.name) {
        return { statusCode: 409, body: JSON.stringify({ error: 'Please add your full name in Account first — it goes on your certificate.' }) };
    }

    return {
        statusCode: 200,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store, private' },
        body: JSON.stringify({
            name: row.name,
            title: row.title,
            cohortName: row.cohort_name,
            completedOn: toDateString(row.completed_on),
            certificateNo: row.certificate_no,
            template: `/img/certificates/${row.certificate_template}.png`,
            verifyUrl: verifyUrl(row.certificate_no)
        })
    };
};
