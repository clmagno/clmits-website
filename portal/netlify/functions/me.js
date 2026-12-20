const { getDb } = require('./_lib/db');
const { getSessionUser } = require('./_lib/auth');
const { toDateString } = require('./_lib/dates');

exports.handler = async (event) => {
    if (event.httpMethod !== 'GET') {
        return { statusCode: 405, body: 'Method Not Allowed' };
    }

    const sessionUser = getSessionUser(event);
    if (!sessionUser) {
        return { statusCode: 401, body: JSON.stringify({ error: 'Not signed in.' }) };
    }

    const sql = getDb();

    // Deactivated accounts lose their session; everyone else gets a last-active stamp (≤ once an hour).
    const [state] = await sql`
        update users set last_seen_at = now()
        where id = ${sessionUser.id} and deactivated_at is null
          and (last_seen_at is null or last_seen_at < now() - interval '1 hour')
        returning id
    `;
    if (!state) {
        const [u] = await sql`select deactivated_at from users where id = ${sessionUser.id}`;
        if (!u || u.deactivated_at) {
            return { statusCode: 401, headers: { 'Cache-Control': 'no-store' }, body: JSON.stringify({ error: 'This account is inactive.' }) };
        }
    }

    const [me] = await sql`select full_name, subscription_until, role, must_change_password, google_email from users where id = ${sessionUser.id}`;
    const active = Boolean(me && me.subscription_until && new Date(me.subscription_until) > new Date());
    const role = me ? me.role : 'student';

    const courses = await sql`
        select
            c.slug,
            c.title,
            c.description,
            count(m.id)::int as total_modules,
            count(mp.module_id)::int as completed_modules
        from courses c
        left join modules m on m.course_id = c.id
        left join module_progress mp on mp.module_id = m.id and mp.user_id = ${sessionUser.id}
        where c.requires_subscription = true
        group by c.slug, c.title, c.description
        order by c.title
    `;

    // Don't advertise "Reserve your slot" for a bootcamp the learner is
    // already actively enrolled in via a cohort.
    const offerings = await sql`
        select c.slug, c.title, c.description, c.inquiry_interest
        from courses c
        where c.is_catalog_only = true
        and not exists (
            select 1 from cohort_enrollments ce
            join cohorts co on co.id = ce.cohort_id
            where co.course_id = c.id and ce.user_id = ${sessionUser.id} and ce.status = 'active'
        )
        order by c.title
    `;

    const [cohortRow] = await sql`
        select co.id, co.name, co.schedule_type, co.start_date, co.duration_weeks,
               co.meet_link, co.drive_folder_url, co.completed_on,
               ce.enrolled_at, ce.certificate_no,
               c.title as course_title, c.slug as course_slug, c.lesson_plan
        from cohort_enrollments ce
        join cohorts co on co.id = ce.cohort_id
        join courses c on c.id = co.course_id
        where ce.user_id = ${sessionUser.id} and ce.status = 'active'
        order by co.start_date desc
        limit 1
    `;

    // Reviewing the program is required from the final week's class onward
    // (cohort start + 7*(weeks-1) days, Manila calendar). Until the student
    // submits one, the dashboard blocks with a prompt (review-submit.js).
    let review = null;
    if (cohortRow) {
        const startYMD = toDateString(cohortRow.start_date);
        const [y, m, d] = startYMD.split('-').map(Number);
        const dueDate = new Date(Date.UTC(y, m - 1, d + 7 * (cohortRow.duration_weeks - 1))).toISOString().slice(0, 10);
        const todayManila = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
        const [submitted] = await sql`
            select status from reviews where user_id = ${sessionUser.id} and cohort_id = ${cohortRow.id}
        `;
        // Past students invited after their batch was marked complete (e.g.
        // Batch 1 alumni) see the review card but aren't blocked by it.
        const invitedAfterCompletion = cohortRow.completed_on
            && new Date(cohortRow.enrolled_at) > new Date(`${toDateString(cohortRow.completed_on)}T23:59:59+08:00`);
        review = {
            dueDate,
            submitted: Boolean(submitted),
            required: !submitted && todayManila >= dueDate && !invitedAfterCompletion
        };
    }

    const cohort = cohortRow ? {
        name: cohortRow.name,
        courseTitle: cohortRow.course_title,
        courseSlug: cohortRow.course_slug,
        scheduleType: cohortRow.schedule_type,
        startDate: toDateString(cohortRow.start_date),
        durationWeeks: cohortRow.duration_weeks,
        meetLink: cohortRow.meet_link,
        driveFolderUrl: cohortRow.drive_folder_url,
        lessonPlan: cohortRow.lesson_plan,
        completedOn: cohortRow.completed_on ? toDateString(cohortRow.completed_on) : null,
        hasCertificate: Boolean(cohortRow.completed_on && cohortRow.certificate_no),
        review
    } : null;

    return {
        statusCode: 200,
        // This is per-session state (role, subscription, mustChangePassword,
        // etc.) -- Netlify's edge cache for Functions varies by query string
        // only, NOT by cookie (confirmed via the Netlify-Vary: query response
        // header), so without an explicit no-store a cached response here
        // could be reused across different logged-in users or simply go
        // stale after a password/name change until something else busts it.
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store, private' },
        body: JSON.stringify({
            id: sessionUser.id,
            email: sessionUser.email,
            fullName: me ? me.full_name : null,
            googleEmail: me ? me.google_email : null,
            role,
            mustChangePassword: Boolean(me && me.must_change_password),
            canManageContent: role === 'admin' || role === 'instructor',
            subscription: { active, until: me ? me.subscription_until : null },
            courses,
            offerings,
            cohort
        })
    };
};
