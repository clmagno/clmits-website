const { getDb } = require('./_lib/db');
const { getSessionUser } = require('./_lib/auth');
const { courseAccess } = require('./_lib/moduleAccess');

exports.handler = async (event) => {
    if (event.httpMethod !== 'GET') {
        return { statusCode: 405, body: 'Method Not Allowed' };
    }

    const slug = (event.queryStringParameters || {}).slug;
    if (!slug) {
        return { statusCode: 400, body: JSON.stringify({ error: 'Missing slug.' }) };
    }

    const sql = getDb();
    const [course] = await sql`select id, slug, title, description, requires_subscription, is_private from courses where slug = ${slug}`;
    if (!course) {
        return { statusCode: 404, body: JSON.stringify({ error: 'Course not found.' }) };
    }

    const sessionUser = getSessionUser(event);

    // "enrolled" = can open every module (_lib/moduleAccess.js): an active
    // subscription for a subscription course, an enrollment for a private one,
    // a sign-in otherwise; staff always. A private course doesn't exist for
    // anyone else, so it isn't even listed to them.
    const { enrolled } = await courseAccess(sql, sessionUser, course);
    if (course.is_private && !enrolled) {
        return { statusCode: 404, body: JSON.stringify({ error: 'Course not found.' }) };
    }

    const modules = await sql`
        select m.id, m.position, m.title, m.description, m.video_url, m.reading_content, m.is_free_preview,
            (select q.id from quizzes q where q.module_id = m.id limit 1) as quiz_id,
            exists (
                select 1 from module_progress mp
                where mp.module_id = m.id and mp.user_id = ${sessionUser ? sessionUser.id : null}
            ) as completed
        from modules m
        where m.course_id = ${course.id}
        order by m.position
    `;

    // Most recent attempt per quiz, so a learner revisiting a module sees
    // their last score instead of a blank "Take the Quiz" every time. One
    // query for everything (small dataset at this scale) instead of N+1,
    // and simpler/safer than an `= any(uuid[])` param against Neon's driver.
    let latestAttemptByQuiz = new Map();
    if (sessionUser) {
        const attempts = await sql`
            select quiz_id, score, total
            from quiz_attempts
            where user_id = ${sessionUser.id}
            order by created_at desc
        `;
        for (const a of attempts) {
            if (!latestAttemptByQuiz.has(a.quiz_id)) latestAttemptByQuiz.set(a.quiz_id, a);
        }
    }

    // Attached files (module_resources), listed only for unlocked modules.
    const resourceRows = await sql`
        select r.id, r.module_id, r.kind, r.title, r.filename
        from module_resources r join modules m on m.id = r.module_id
        where m.course_id = ${course.id}
        order by r.position, r.created_at
    `;
    const resourcesByModule = new Map();
    for (const r of resourceRows) {
        if (!resourcesByModule.has(r.module_id)) resourcesByModule.set(r.module_id, []);
        resourcesByModule.get(r.module_id).push({ id: r.id, kind: r.kind, title: r.title, filename: r.filename });
    }

    const payload = modules.map((m) => {
        const unlocked = m.is_free_preview || enrolled;
        const attempt = unlocked && m.quiz_id ? latestAttemptByQuiz.get(m.quiz_id) : null;
        return {
            id: m.id,
            position: m.position,
            title: m.title,
            description: m.description,
            locked: !unlocked,
            completed: unlocked && m.completed,
            hasQuiz: unlocked && Boolean(m.quiz_id),
            // Never send video/reading/quiz presence for a module the caller hasn't unlocked.
            video_url: unlocked ? m.video_url : null,
            reading_content: unlocked ? m.reading_content : null,
            resources: unlocked ? (resourcesByModule.get(m.id) || []) : [],
            resourceCount: (resourcesByModule.get(m.id) || []).length,
            lastQuizScore: attempt ? attempt.score : null,
            lastQuizTotal: attempt ? attempt.total : null
        };
    });

    return {
        statusCode: 200,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store, private' },
        body: JSON.stringify({
            course: { slug: course.slug, title: course.title, description: course.description, isPrivate: course.is_private },
            enrolled,
            requiresSubscription: course.requires_subscription,
            signedIn: Boolean(sessionUser),
            modules: payload
        })
    };
};
