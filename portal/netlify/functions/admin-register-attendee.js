const bcrypt = require('bcryptjs');
const { getDb } = require('./_lib/db');
const { getSessionUser } = require('./_lib/auth');
const { requireRole } = require('./_lib/roles');
const { syncClassAccessQuietly } = require('./_lib/classAccess');
const { generateTempPassword } = require('./_lib/tempPassword');
const { welcomeEmail, cohortAddedEmail, alumniWelcomeEmail, alumniAddedEmail } = require('./_lib/emailTemplates');
const { normalizeCertNo, nextCertNo } = require('./_lib/certificates');
const { sendMail } = require('./_lib/email');
const { parsePlan, applyPlan } = require('./_lib/registrationPlan');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

exports.handler = async (event) => {
    const sessionUser = getSessionUser(event);
    const auth = await requireRole(sessionUser, ['admin']);
    if (!auth.ok) {
        return { statusCode: auth.statusCode, body: JSON.stringify({ error: auth.error }) };
    }

    let body;
    try {
        body = JSON.parse(event.body || '{}');
    } catch (err) {
        return { statusCode: 400, body: JSON.stringify({ error: 'Invalid request body' }) };
    }

    const fullName = String(body.fullName || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const phone = body.phone ? String(body.phone).trim() : null;
    const cohortId = String(body.cohortId || '').trim();
    const tier = String(body.tier || '').trim();

    if (!fullName || !EMAIL_RE.test(email) || !cohortId || !['early_bird', 'standard'].includes(tier)) {
        return { statusCode: 400, body: JSON.stringify({ error: 'Name, a valid email, a cohort, and a pricing tier are required.' }) };
    }

    // Optional: adding a clmits.com registrant with special-discount payment
    // terms. Validated up front so a bad plan fails before any account is
    // created or email goes out.
    const registrationId = body.registrationId ? String(body.registrationId).trim() : null;
    let plan = null;
    if (body.plan) {
        if (!registrationId) {
            return { statusCode: 400, body: JSON.stringify({ error: 'Payment terms need a registrationId.' }) };
        }
        const parsed = parsePlan(body.plan);
        if (parsed.error) {
            return { statusCode: 400, body: JSON.stringify({ error: parsed.error }) };
        }
        plan = parsed.plan;
    }

    const sql = getDb();
    const portalUrl = process.env.PORTAL_URL || 'https://portal.clmits.com';

    const [cohort] = await sql`
        select co.id, co.name, co.schedule_type, co.start_date, co.duration_weeks, co.meet_link, co.completed_on,
               coalesce(nullif(co.certificate_title, ''), c.title) as certificate_title,
               c.title as course_title, c.setup_guide_url
        from cohorts co join courses c on c.id = co.course_id
        where co.id = ${cohortId}
    `;
    if (!cohort) {
        return { statusCode: 404, body: JSON.stringify({ error: 'Cohort not found.' }) };
    }

    let updatedRegistration = null;
    if (plan) {
        const result = await applyPlan(sql, registrationId, plan);
        if (result.error) {
            return { statusCode: result.statusCode, body: JSON.stringify({ error: result.error }) };
        }
        updatedRegistration = result.registration;
    }

    // Inviting a past student into a completed batch: certificate number
    // (typed, or the next one from the cohort's prefix) and an alumni email.
    const completed = Boolean(cohort.completed_on);
    const cert = normalizeCertNo(body.certificateNo);
    if (cert.error) return { statusCode: 400, body: JSON.stringify({ error: cert.error }) };
    let certificateNo = cert.value;
    if (completed && !certificateNo) certificateNo = await nextCertNo(sql, cohortId);
    if (certificateNo) {
        const [taken] = await sql`select 1 from cohort_enrollments ce join users u on u.id = ce.user_id where ce.certificate_no = ${certificateNo} and u.email <> ${email}`;
        if (taken) return { statusCode: 409, body: JSON.stringify({ error: `Certificate number ${certificateNo} is already used by someone else.` }) };
    }
    const alumniInfo = { programTitle: cohort.certificate_title, cohortName: cohort.name };

    const cohortForEmail = {
        schedule_type: cohort.schedule_type,
        start_date: cohort.start_date,
        durationWeeks: cohort.duration_weeks,
        meetLink: cohort.meet_link,
        setupGuideUrl: cohort.setup_guide_url
    };

    const [existingUser] = await sql`select id, full_name from users where email = ${email}`;

    let userId;
    let emailResult;

    if (existingUser) {
        // Already has an account (e.g. signed up for a self-paced course
        // first) -- attach them to this cohort, never touch their password.
        userId = existingUser.id;
        if (!existingUser.full_name && fullName) {
            await sql`update users set full_name = ${fullName}, phone = coalesce(phone, ${phone}) where id = ${userId}`;
        }

        const { subject, html } = completed ? alumniAddedEmail({ fullName: existingUser.full_name || fullName, ...alumniInfo, portalUrl }) : cohortAddedEmail({
            fullName: existingUser.full_name || fullName,
            courseTitle: cohort.course_title,
            cohort: cohortForEmail,
            portalUrl
        });
        try {
            await sendMail({ to: email, subject, html });
            emailResult = { sent: true };
        } catch (err) {
            emailResult = { sent: false, error: err.message };
        }
    } else {
        const tempPassword = generateTempPassword();
        const passwordHash = await bcrypt.hash(tempPassword, 10);
        const [created] = await sql`
            insert into users (email, password_hash, full_name, phone, must_change_password)
            values (${email}, ${passwordHash}, ${fullName}, ${phone}, true)
            returning id
        `;
        userId = created.id;
        // A previously deleted student coming back: their email is no longer 'removed'.
        await sql`delete from removed_students where email = lower(${email})`;

        const { subject, html } = completed ? alumniWelcomeEmail({ fullName, email, tempPassword, ...alumniInfo, portalUrl }) : welcomeEmail({
            fullName,
            email,
            tempPassword,
            courseTitle: cohort.course_title,
            cohort: cohortForEmail,
            portalUrl
        });
        try {
            await sendMail({ to: email, subject, html });
            emailResult = { sent: true };
        } catch (err) {
            // Don't lose the only copy of the plaintext password -- hand it
            // back to the admin to deliver manually if the send failed.
            emailResult = { sent: false, error: err.message, tempPassword };
        }
    }

    await sql`
        insert into cohort_enrollments (user_id, cohort_id, tier, certificate_no)
        values (${userId}, ${cohortId}, ${tier}, ${certificateNo})
        on conflict (user_id, cohort_id) do update set status = 'active', tier = ${tier},
            certificate_no = coalesce(${certificateNo}, cohort_enrollments.certificate_no)
    `;
    // Calendar invite + Drive viewer access right away (the hourly sync is the safety net).
    await syncClassAccessQuietly(sql, cohortId);

    return {
        statusCode: 201,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            ok: true,
            userId,
            isNewAccount: !existingUser,
            emailSent: emailResult.sent,
            emailError: emailResult.sent ? null : emailResult.error,
            tempPassword: emailResult.tempPassword || null,
            certificateNo,
            registration: updatedRegistration
        })
    };
};
