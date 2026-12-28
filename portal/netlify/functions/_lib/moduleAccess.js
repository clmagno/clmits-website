// Who can open a course and its modules (reading, quiz, attached files).
//   - Admins and instructors (facilitators): always.
//   - Private course (courses.is_private): only learners with an enrollments
//     row for it. Free-preview modules don't apply, so nothing leaks.
//   - Subscription course: free-preview modules are open to everyone; the rest
//     need an active subscription.
//   - Any other course: any signed-in user.
// `course` is any row with requires_subscription, is_private and the course id
// as `course_id` (or `id`).

async function courseAccess(sql, sessionUser, course) {
    if (!sessionUser) return { signedIn: false, staff: false, enrolled: false };
    const [me] = await sql`select role, subscription_until from users where id = ${sessionUser.id}`;
    if (!me) return { signedIn: false, staff: false, enrolled: false };
    const staff = me.role === 'admin' || me.role === 'instructor';
    if (staff) return { signedIn: true, staff, enrolled: true };
    if (course.is_private) {
        const courseId = course.course_id || course.id;
        const [row] = await sql`select 1 as ok from enrollments where user_id = ${sessionUser.id} and course_id = ${courseId}`;
        return { signedIn: true, staff, enrolled: Boolean(row) };
    }
    if (!course.requires_subscription) return { signedIn: true, staff, enrolled: true };
    return { signedIn: true, staff, enrolled: Boolean(me.subscription_until && new Date(me.subscription_until) > new Date()) };
}

async function canOpenModule(sql, sessionUser, moduleRow) {
    if (moduleRow.is_free_preview && !moduleRow.is_private) return true;
    return (await courseAccess(sql, sessionUser, moduleRow)).enrolled;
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

module.exports = { courseAccess, canOpenModule, MAX_RESOURCE_BYTES, contentTypeFor };
