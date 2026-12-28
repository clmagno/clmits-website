const { GCASH, gcashInstructionsHtml } = require('./manualPayment');

// Pure formatting helpers (no DB/network) -- kept separate and exported so
// they can be unit-tested directly for timezone/off-by-one-day bugs.

const MONTH_NAMES = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
];

// Accepts either a 'YYYY-MM-DD' string or the real JS Date object the Neon
// driver actually returns for a Postgres `date` column (it represents
// correct local midnight -- read it with local getters, never toISOString/
// UTC, which would shift the calendar date backward by a day).
function formatDateYMD(value) {
    let y, m, d;
    if (value instanceof Date) {
        y = value.getFullYear();
        m = value.getMonth() + 1;
        d = value.getDate();
    } else {
        [y, m, d] = String(value).slice(0, 10).split('-').map(Number);
    }
    return `${MONTH_NAMES[m - 1]} ${d}, ${y}`;
}

function scheduleDaysAndTime(scheduleType) {
    if (scheduleType === 'weekend') {
        return { days: 'Saturdays', time: '1:00 PM – 4:00 PM' };
    }
    return { days: 'Tuesdays, Wednesdays & Fridays', time: '7:00 PM' };
}

function escapeHtml(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function firstNameOf(fullName) {
    const trimmed = String(fullName || '').trim();
    if (!trimmed) return 'there';
    return trimmed.split(/\s+/)[0];
}

const SIGNATURE_HTML = `
    <p>See you in class!</p>
    <p style="margin-top:24px;">Best regards,</p>
    <p style="margin:0;"><strong>Christopher Lloyd Magno</strong><br>
    Founder, CL Magno I.T. Solutions</p>
    <p style="margin-top:8px;color:#555;">0918-685-1819<br>02 8654 2970</p>
`;

const BASE_STYLE = 'font-family: Arial, Helvetica, sans-serif; font-size: 15px; line-height: 1.6; color: #111;';

// Full welcome email for a brand-new account: schedule + Meet link + setup
// guide + the "Hello World" pre-work challenge + login credentials.
function welcomeEmail({ fullName, email, tempPassword, courseTitle, cohort, portalUrl }) {
    const { days, time } = scheduleDaysAndTime(cohort.schedule_type);
    const firstClassDate = formatDateYMD(cohort.start_date);
    const setupGuideSection = cohort.setupGuideUrl
        ? `<p><strong>1. Download the Setup Guide:</strong> <a href="${escapeHtml(cohort.setupGuideUrl)}">${escapeHtml(cohort.setupGuideUrl)}</a></p>
           <p style="margin-top:-8px;color:#555;">Inside: Step-by-step instructions to install Python, VS Code, and Git.</p>`
        : '';
    const meetSection = cohort.meetLink
        ? `<p><strong>Link:</strong> <a href="${escapeHtml(cohort.meetLink)}">${escapeHtml(cohort.meetLink)}</a></p>`
        : `<p><strong>Link:</strong> We'll send the class link separately before your first session.</p>`;

    const subject = `Welcome to ${courseTitle} — Your Pre-Work Starter Pack`;

    const html = `
    <meta charset="UTF-8">
    <div style="${BASE_STYLE}">
        <p>Hi ${escapeHtml(firstNameOf(fullName))},</p>

        <p>Congratulations on securing your spot in the CL Magno I.T. Solutions <strong>${escapeHtml(courseTitle)}</strong>!
        You've just taken the first step toward mastering one of the most high-demand skills in the tech industry.
        Over the next ${cohort.durationWeeks} weeks, we are going to build serious infrastructure, write professional-grade code,
        and turn you into a job-ready professional.</p>

        <p>We move fast. To ensure we can dive straight into coding on Day 1, I need you to complete a few setup tasks beforehand.</p>

        <p style="font-weight:bold;margin-top:24px;">👇 YOUR PRE-WORK STARTER PACK</p>
        <p>Please complete the following steps before our first session on ${firstClassDate}.</p>

        ${setupGuideSection}

        <p><strong>2. The "Hello World" Challenge:</strong> Once you have installed the tools from the Setup Guide, I have a small challenge for you:</p>
        <ul>
            <li>Create a folder named <code>CLMagno_Bootcamp</code>.</li>
            <li>Inside, create a file named <code>hello.py</code>.</li>
            <li>Write a script that prints: <code>"I am ready to be a Data Engineer!"</code></li>
        </ul>

        <p style="font-weight:bold;margin-top:24px;">🗓️ FIRST CLASS REMINDER:</p>
        <p><strong>Date:</strong> ${firstClassDate}</p>
        <p><strong>Time:</strong> ${days}, ${time}</p>
        ${meetSection}

        <p>If you get stuck on any of the installation steps, don't worry! Send a screenshot of the error to us,
        and I (or one of our mentors) will help you out.</p>

        <div style="margin:24px 0;padding:16px;border:1px solid #ddd;border-radius:8px;background:#f7f7f7;">
            <p style="margin:0 0 8px 0;font-weight:bold;">Your Portal Login</p>
            <p style="margin:0;">Email: ${escapeHtml(email)}</p>
            <p style="margin:0;">Temporary Password: <code>${escapeHtml(tempPassword)}</code></p>
            <p style="margin:8px 0 0 0;"><a href="${escapeHtml(portalUrl)}/login.html">${escapeHtml(portalUrl)}/login.html</a></p>
            <p style="margin:8px 0 0 0;color:#b45309;font-weight:bold;">⚠️ This is a temporary password. Please log in and change it from your Account page as soon as possible.</p>
        </div>

        ${SIGNATURE_HTML}
    </div>`;

    return { subject, html };
}

// Lighter email for an attendee who already has a portal account (e.g. they
// signed up for a self-paced course first) -- adds them to a cohort without
// ever touching their existing password.
function cohortAddedEmail({ fullName, courseTitle, cohort, portalUrl }) {
    const { days, time } = scheduleDaysAndTime(cohort.schedule_type);
    const firstClassDate = formatDateYMD(cohort.start_date);
    const meetSection = cohort.meetLink
        ? `<p><strong>Link:</strong> <a href="${escapeHtml(cohort.meetLink)}">${escapeHtml(cohort.meetLink)}</a></p>`
        : `<p><strong>Link:</strong> We'll send the class link separately before your first session.</p>`;
    const setupGuideSection = cohort.setupGuideUrl
        ? `<p><strong>Setup Guide:</strong> <a href="${escapeHtml(cohort.setupGuideUrl)}">${escapeHtml(cohort.setupGuideUrl)}</a></p>`
        : '';

    const subject = `You're In! ${courseTitle} — Schedule & Class Link`;

    const html = `
    <meta charset="UTF-8">
    <div style="${BASE_STYLE}">
        <p>Hi ${escapeHtml(firstNameOf(fullName))},</p>

        <p>You're all set for the CL Magno I.T. Solutions <strong>${escapeHtml(courseTitle)}</strong>! Here's your first-class info:</p>

        <p style="font-weight:bold;margin-top:24px;">🗓️ FIRST CLASS REMINDER:</p>
        <p><strong>Date:</strong> ${firstClassDate}</p>
        <p><strong>Time:</strong> ${days}, ${time}</p>
        ${meetSection}
        ${setupGuideSection}

        <p>Log in to your existing portal account to see the full schedule and lesson plan any time:
        <a href="${escapeHtml(portalUrl)}/login.html">${escapeHtml(portalUrl)}/login.html</a></p>

        <p>If you get stuck on anything, send us a message and we'll help you out.</p>

        ${SIGNATURE_HTML}
    </div>`;

    return { subject, html };
}

// Sent to a cohort's active roster after its schedule changes
// (admin-cohort-notify.js). States the CURRENT schedule from the cohort row,
// plus an optional note from the admin (e.g. why it moved).
function scheduleUpdateEmail({ fullName, courseTitle, cohort, note, portalUrl }) {
    const { days, time } = scheduleDaysAndTime(cohort.schedule_type);
    const firstClassDate = formatDateYMD(cohort.start_date);
    const meetSection = cohort.meetLink
        ? `<p><strong>Link:</strong> <a href="${escapeHtml(cohort.meetLink)}">${escapeHtml(cohort.meetLink)}</a></p>`
        : `<p><strong>Link:</strong> We'll send the class link separately before your first session.</p>`;
    const noteSection = note
        ? `<p>${escapeHtml(note).replace(/\r?\n/g, '<br>')}</p>`
        : '';

    const subject = `Schedule Update — ${courseTitle}`;

    const html = `
    <meta charset="UTF-8">
    <div style="${BASE_STYLE}">
        <p>Hi ${escapeHtml(firstNameOf(fullName))},</p>

        <p>Please take note of the updated class schedule for the CL Magno I.T. Solutions <strong>${escapeHtml(courseTitle)}</strong>:</p>

        <p style="font-weight:bold;margin-top:24px;">🗓️ UPDATED SCHEDULE:</p>
        <p><strong>Days:</strong> ${cohort.schedule_type === 'weekend' ? 'Every Saturday' : days}${cohort.durationWeeks ? `, for ${cohort.durationWeeks} weeks` : ''}</p>
        <p><strong>Time:</strong> ${time}</p>
        <p><strong>First class:</strong> ${firstClassDate}</p>
        ${meetSection}
        ${noteSection}

        <p>Your portal always shows the latest schedule:
        <a href="${escapeHtml(portalUrl)}/login.html">${escapeHtml(portalUrl)}/login.html</a></p>

        <p>If the new schedule doesn't work for you, just reply to this email and we'll sort it out.</p>

        ${SIGNATURE_HTML}
    </div>`;

    return { subject, html };
}

function bookPurchaseEmail({ fullName, bookTitle, unlockUrl }) {
    const subject = `You're In! Full Access — ${bookTitle}`;

    const unlockSection = unlockUrl
        ? `<p>Your full access is unlocked already — just click through:</p>
           <p><a href="${escapeHtml(unlockUrl)}" style="display:inline-block;background:#050505;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:bold;">Read the Full Book →</a></p>
           <p style="font-size:13px;color:#555;">Keep this email — that link is your permanent access key to the full book.</p>`
        : `<p>We're finishing this book's full content and will email it to you directly — usually within 24 hours. Thanks for your patience!</p>`;

    const html = `
    <meta charset="UTF-8">
    <div style="${BASE_STYLE}">
        <p>Hi ${escapeHtml(firstNameOf(fullName))},</p>

        <p>Thank you for purchasing full access to <strong>${escapeHtml(bookTitle)}</strong>!</p>

        ${unlockSection}

        <p>If anything doesn't work, just reply to this email with your receipt and we'll sort it out.</p>

        ${SIGNATURE_HTML}
    </div>`;

    return { subject, html };
}

// An admin-edited plain-text message as email HTML: line breaks kept,
// bare URLs made clickable. Used by the "edit, then send" reminders.
function plainTextEmailHtml(text) {
    const linked = escapeHtml(text).replace(/https?:\/\/[^\s<]+/g, (url) => `<a href="${url}">${url}</a>`);
    return `<meta charset="UTF-8"><div style="${BASE_STYLE}">${linked.replace(/\r?\n/g, '<br>')}</div>`;
}

function formatPeso(centavos) {
    return `₱${(centavos / 100).toLocaleString('en-PH', { maximumFractionDigits: 0 })}`;
}

// Follow-up for a registrant who reserved but never paid. Their slot is only
// held for a limited time (slots.js PENDING_HOLD_MINUTES), so the message
// is: pay now to actually secure it. Payment is GCash or cash (manualPayment.js). slotsLeft / deadline are
// optional -- each urgency line only appears when there's a real number or
// date behind it.
function paymentReminderEmail({ fullName, offeringTitle, tierLabel, amountDueCentavos, totalCentavos, reference, slotsLeft, poolLabel, deadline }) {
    const subject = `Action needed: your slot in ${offeringTitle} isn't confirmed yet`;

    const slotsLine = slotsLeft != null
        ? `<p style="color:#b45309;font-weight:bold;">⏳ Only ${slotsLeft} ${escapeHtml(poolLabel)} slot${slotsLeft === 1 ? '' : 's'} left for the upcoming batch — and slots go to whoever pays first.</p>`
        : `<p style="color:#b45309;font-weight:bold;">⏳ Slots for the upcoming batch are limited and go to whoever pays first.</p>`;
    const deadlineLine = deadline
        ? `<p>Your ${escapeHtml(poolLabel)} rate is available until <strong>${formatDateYMD(deadline)}</strong>.</p>`
        : '';
    const totalLine = totalCentavos > amountDueCentavos
        ? `<p style="margin:4px 0 0 0;color:#555;font-size:13px;">(of ${formatPeso(totalCentavos)} total — the rest follows your payment plan)</p>`
        : '';

    const html = `
    <meta charset="UTF-8">
    <div style="${BASE_STYLE}">
        <p>Hi ${escapeHtml(firstNameOf(fullName))},</p>

        <p>Thank you for registering for the <strong>${escapeHtml(offeringTitle)}</strong>! We noticed your payment hasn't gone through yet,
        so <strong>your slot isn't reserved yet</strong>.</p>

        ${slotsLine}
        ${deadlineLine}

        <div style="margin:24px 0;padding:16px;border:1px solid #ddd;border-radius:8px;background:#f7f7f7;">
            <p style="margin:0;font-weight:bold;">${escapeHtml(tierLabel)}</p>
            <p style="margin:8px 0 0 0;font-size:18px;"><strong>${formatPeso(amountDueCentavos)}</strong> to confirm your slot</p>
            ${totalLine}
        </div>
        ${gcashInstructionsHtml({ amountCentavos: amountDueCentavos, reference })}

        <p>Once your payment is in, we'll send your Pre-Work Starter Pack and class link.</p>

        <p>Already paid, or have a question? Just reply to this email or message us on
        <a href="https://m.me/clmits">Messenger</a> — we're happy to help.</p>

        <p style="margin-top:24px;">Best regards,</p>
        <p style="margin:0;"><strong>Christopher Lloyd Magno</strong><br>
        Founder, CL Magno I.T. Solutions</p>
        <p style="margin-top:8px;color:#555;">0918-685-1819<br>02 8654 2970</p>
    </div>`;

    return { subject, html };
}

// Sent right after someone reserves on clmits.com (bootcamp-checkout.js):
// their slot is reserved but unpaid -- here's how to pay.
function reservationReceivedEmail({ fullName, offeringTitle, tierLabel, amountDueCentavos, totalCentavos, reference, note }) {
    const subject = `Reservation received — ${offeringTitle} (payment reference ${reference})`;
    const totalLine = totalCentavos > amountDueCentavos
        ? `<p style="margin:4px 0 0 0;color:#555;font-size:13px;">(of ${formatPeso(totalCentavos)} total — ${escapeHtml(note ? note.replace(/^\+\s*/, 'then ') : 'the rest follows your payment plan')})</p>`
        : '';

    const html = `
    <meta charset="UTF-8">
    <div style="${BASE_STYLE}">
        <p>Hi ${escapeHtml(firstNameOf(fullName))},</p>

        <p>Thank you for reserving a slot in the <strong>${escapeHtml(offeringTitle)}</strong>! To confirm your slot, please settle your first payment:</p>

        <div style="margin:24px 0 0 0;padding:16px;border:1px solid #ddd;border-radius:8px;">
            <p style="margin:0;font-weight:bold;">${escapeHtml(tierLabel)}</p>
            <p style="margin:8px 0 0 0;font-size:18px;"><strong>${formatPeso(amountDueCentavos)}</strong> due now</p>
            ${totalLine}
            <p style="margin:8px 0 0 0;font-size:13px;color:#555;">Payment reference: <strong>${escapeHtml(reference)}</strong></p>
        </div>
        ${gcashInstructionsHtml({ amountCentavos: amountDueCentavos, reference })}

        <p>Once we confirm your payment, we'll send your Pre-Work Starter Pack and class link.</p>

        <p>Questions? Just reply to this email or message us on <a href="https://m.me/clmits">Messenger</a>.</p>

        <p style="margin-top:24px;">Best regards,</p>
        <p style="margin:0;"><strong>Christopher Lloyd Magno</strong><br>
        Founder, CL Magno I.T. Solutions</p>
        <p style="margin-top:8px;color:#555;">0918-685-1819<br>02 8654 2970</p>
    </div>`;

    return { subject, html };
}

// Plain-text version of paymentReminderEmail, prefilled into the admin's
// editable draft (admin-send-payment-reminder.js, mode 'draft').
function paymentReminderText({ fullName, offeringTitle, tierLabel, amountDueCentavos, totalCentavos, reference, slotsLeft, poolLabel, deadline }) {
    const lines = [
        `Hi ${firstNameOf(fullName)},`,
        '',
        `Thank you for registering for the ${offeringTitle}! We haven't received your payment yet, so your slot isn't confirmed yet.`,
        ''
    ];
    lines.push(slotsLeft != null
        ? `Only ${slotsLeft} ${poolLabel} slot${slotsLeft === 1 ? '' : 's'} left for the upcoming batch — slots go to whoever pays first.`
        : 'Slots for the upcoming batch are limited and go to whoever pays first.');
    if (deadline) lines.push(`Your ${poolLabel} rate is available until ${formatDateYMD(deadline)}.`);
    lines.push(
        '',
        `${tierLabel}: ${formatPeso(amountDueCentavos)} to confirm your slot${totalCentavos > amountDueCentavos ? ` (of ${formatPeso(totalCentavos)} total)` : ''}`,
        `Payment reference: ${reference}`,
        '',
        'How to pay:',
        `• GCash: send ${formatPeso(amountDueCentavos)} to ${GCASH.number} (${GCASH.name}) and put "${reference}" in the message.`,
        '  Then reply to this email with a screenshot of your GCash receipt (showing the reference number) so we can confirm it.',
        '• Cash: if online payment isn’t possible, just let us know and we’ll arrange to collect it in person.',
        '',
        "Once your payment is in, we'll send your Pre-Work Starter Pack and class link.",
        '',
        'Best regards,',
        'Christopher Lloyd Magno',
        'Founder, CL Magno I.T. Solutions',
        '0918-685-1819'
    );
    return {
        subject: `Action needed: your slot in ${offeringTitle} isn't confirmed yet`,
        body: lines.join('\n')
    };
}

// Sent when an admin grades a submission or returns it for revision
// (admin-submissions.js).
function submissionReviewedEmail({ fullName, activityTitle, status, score, maxPoints, feedback, portalUrl }) {
    const graded = status === 'graded';
    const subject = graded
        ? `Graded: ${activityTitle} — ${score}/${maxPoints}`
        : `Revision requested: ${activityTitle}`;
    const feedbackSection = feedback
        ? `<div style="margin:16px 0;padding:16px;border-left:4px solid #0f8ec2;background:#f7f7f7;">
               <p style="margin:0 0 8px 0;font-weight:bold;">Instructor feedback</p>
               <p style="margin:0;">${escapeHtml(feedback).replace(/\r?\n/g, '<br>')}</p>
           </div>`
        : '';

    const html = `
    <meta charset="UTF-8">
    <div style="${BASE_STYLE}">
        <p>Hi ${escapeHtml(firstNameOf(fullName))},</p>
        ${graded
            ? `<p>Your submission for <strong>${escapeHtml(activityTitle)}</strong> has been graded: <strong>${score} / ${maxPoints}</strong>.</p>`
            : `<p>Your submission for <strong>${escapeHtml(activityTitle)}</strong> needs a few changes before it can be graded. Please update your work and resubmit it from the portal.</p>`}
        ${feedbackSection}
        <p>See all your activities and grades in the portal:
        <a href="${escapeHtml(portalUrl)}/dashboard.html">${escapeHtml(portalUrl)}/dashboard.html</a></p>
        ${SIGNATURE_HTML}
    </div>`;

    return { subject, html };
}

// Past students invited into a completed batch (admin-register-attendee.js):
// their recordings, code, and certificate are waiting in the portal.
function alumniBody({ fullName, programTitle, cohortName, portalUrl, loginBlock }) {
    return `
    <meta charset="UTF-8">
    <div style="${BASE_STYLE}">
        <p>Hi ${escapeHtml(firstNameOf(fullName))},</p>

        <p>Congratulations again on completing the <strong>${escapeHtml(programTitle)}</strong> (${escapeHtml(cohortName)})! 🎓</p>

        <p>Your CL Magno I.T. Solutions learning portal is ready. Inside you'll find:</p>
        <ul>
            <li><strong>Session recordings</strong> from your batch</li>
            <li><strong>Code and resources</strong> from the program</li>
            <li><strong>Your Certificate of Completion</strong> &mdash; download it, and add it to LinkedIn with its verification link</li>
            <li><strong>Job Hunt</strong> &mdash; data &amp; cloud job openings matched to the skills you learned</li>
        </ul>

        ${loginBlock}

        <p>While you're there, we'd love a short review of the program &mdash; it really helps future students.</p>

        ${SIGNATURE_HTML}
    </div>`;
}

function alumniWelcomeEmail({ fullName, email, tempPassword, programTitle, cohortName, portalUrl }) {
    const loginBlock = `
        <div style="margin:20px 0;padding:16px;border:1px solid #ddd;border-radius:8px;background:#f7f7f7;">
            <p style="margin:0;"><strong>Sign in:</strong> <a href="${escapeHtml(portalUrl)}/login.html">${escapeHtml(portalUrl)}/login.html</a></p>
            <p style="margin:6px 0 0 0;"><strong>Email:</strong> ${escapeHtml(email)}</p>
            <p style="margin:6px 0 0 0;"><strong>Temporary password:</strong> <code style="font-size:16px;">${escapeHtml(tempPassword)}</code></p>
            <p style="margin:10px 0 0 0;font-size:13px;color:#555;">You'll be asked to set your own password after signing in.</p>
        </div>`;
    return {
        subject: `Your ${programTitle} recordings & certificate are ready`,
        html: alumniBody({ fullName, programTitle, cohortName, portalUrl, loginBlock })
    };
}

function alumniAddedEmail({ fullName, programTitle, cohortName, portalUrl }) {
    const loginBlock = `<p>Sign in with your existing account: <a href="${escapeHtml(portalUrl)}/login.html">${escapeHtml(portalUrl)}/login.html</a></p>`;
    return {
        subject: `Your ${programTitle} recordings & certificate are ready`,
        html: alumniBody({ fullName, programTitle, cohortName, portalUrl, loginBlock })
    };
}

// "Forgot password?" answered by an admin (admin-password-resets.js).
function passwordResetEmail({ fullName, email, tempPassword, portalUrl }) {
    return {
        subject: 'Your new CL Magno I.T. Solutions portal password',
        html: `
    <meta charset="UTF-8">
    <div style="${BASE_STYLE}">
        <p>Hi ${escapeHtml(firstNameOf(fullName))},</p>
        <p>We got your request to reset your portal password. Here's a temporary one:</p>
        <div style="margin:20px 0;padding:16px;border:1px solid #ddd;border-radius:8px;background:#f7f7f7;">
            <p style="margin:0;"><strong>Sign in:</strong> <a href="${escapeHtml(portalUrl)}/login.html">${escapeHtml(portalUrl)}/login.html</a></p>
            <p style="margin:6px 0 0 0;"><strong>Email:</strong> ${escapeHtml(email)}</p>
            <p style="margin:6px 0 0 0;"><strong>Temporary password:</strong> <code style="font-size:16px;">${escapeHtml(tempPassword)}</code></p>
            <p style="margin:10px 0 0 0;font-size:13px;color:#555;">You'll be asked to set your own password right after signing in.</p>
        </div>
        <p>Didn't ask for this? Reply to this email and let us know.</p>
        <p style="margin-top:24px;">Best regards,</p>
        <p style="margin:0;"><strong>CL Magno I.T. Solutions</strong></p>
    </div>`
    };
}

// "Your portal is ready" for a batch that's already running (it started
// before the portal, or students were added mid-way). Unlike welcomeEmail it
// has no pre-work / first-class section. admin-cohort-invite.js.
function portalAccessEmail({ fullName, email, tempPassword, courseTitle, cohortName, scheduleType, meetLink, openThroughWeek, remaining, catchup, hasRecordings, portalUrl }) {
    const { time } = scheduleDaysAndTime(scheduleType);
    const dayName = (ymd) => {
        const [y, m, d] = String(ymd).split('-').map(Number);
        return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
    };
    const subject = `Welcome to your CL Magno student portal — ${cohortName}`;
    const insideItems = [
        openThroughWeek ? `<li><strong>Course materials</strong> for Weeks 1–${openThroughWeek} (view-only). Each new week opens after its class.</li>` : '<li><strong>Course materials</strong> (view-only). Each week opens after its class.</li>',
        hasRecordings ? '<li><strong>Session recordings</strong> of our classes so far, filed under each week.</li>' : '',
        '<li><strong>Your weekly projects</strong> and their due dates. Submit your project link there and see your score and your facilitator’s feedback.</li>',
        '<li><strong>Your class schedule</strong>, the Google Meet link, and notices about breaks or schedule changes.</li>'
    ].filter(Boolean).join('');
    const classes = (remaining || []).map((c, i, all) => `<li>Week ${c.week}${i === all.length - 1 ? ' (final class)' : ''}: ${dayName(c.date)}, ${formatDateYMD(c.date)}, ${time}</li>`).join('');
    const html = `
    <meta charset="UTF-8">
    <div style="${BASE_STYLE}">
        <p>Hi ${escapeHtml(firstNameOf(fullName))},</p>

        <p><strong>Welcome to the CL Magno I.T. Solutions student portal!</strong> 🎉</p>

        <p>You’re in the home stretch of ${escapeHtml(cohortName)}, and we wanted you to finish strong with everything from our classes in one place.
        Your portal is ready at <a href="${escapeHtml(portalUrl)}">${escapeHtml(portalUrl.replace(/^https?:\/\//, ''))}</a>.
        Inside, you’ll find:</p>
        <ul>${insideItems}</ul>

        ${classes ? `<p style="font-weight:bold;margin-top:24px;">🗓️ ${remaining.length === 1 ? 'OUR LAST CLASS' : `OUR LAST ${remaining.length === 2 ? 'TWO' : remaining.length} CLASSES`}</p>
        <ul>${classes}</ul>
        ${meetLink ? `<p>Same Meet link: <a href="${escapeHtml(meetLink)}">${escapeHtml(meetLink)}</a></p>` : ''}` : ''}

        ${catchup ? `<p style="font-weight:bold;margin-top:24px;">📌 CATCHING UP ON PROJECTS</p>
        <p>Projects for Weeks 1–${catchup.throughWeek} are due by <strong>${dayName(catchup.dueOn)}, ${formatDateYMD(catchup.dueOn)}</strong>.
        Submit the ones you’ve finished, and use the time to complete the rest. Later weeks follow their usual weekly due dates, shown in the portal.</p>` : ''}

        <div style="margin:24px 0;padding:16px;border:1px solid #ddd;border-radius:8px;background:#f7f7f7;">
            <p style="margin:0 0 8px 0;font-weight:bold;">Your Portal Login</p>
            <p style="margin:0;">Email: ${escapeHtml(email)}</p>
            <p style="margin:0;">Temporary Password: <code>${escapeHtml(tempPassword)}</code></p>
            <p style="margin:8px 0 0 0;"><a href="${escapeHtml(portalUrl)}/login.html">${escapeHtml(portalUrl)}/login.html</a></p>
            <p style="margin:8px 0 0 0;color:#b45309;font-weight:bold;">⚠️ Please sign in and set your own password right away. Add your name on your Account page too, so it appears correctly on your certificate.</p>
        </div>

        ${SIGNATURE_HTML}
    </div>`;
    return { subject, html };
}

// "You're enrolled" for a private self-paced training (admin-course-learners.js).
// tempPassword is set for learners who have never signed in (fresh login
// details); everyone else is told to sign in with their existing password.
function courseAccessEmail({ fullName, email, tempPassword, courseTitle, courseSlug, moduleCount, note, portalUrl }) {
    const courseUrl = `${portalUrl}/course.html?slug=${encodeURIComponent(courseSlug)}`;
    const noteHtml = note ? `<p>${escapeHtml(note).replace(/\n/g, '<br>')}</p>` : '';
    const login = tempPassword
        ? `<div style="margin:24px 0;padding:16px;border:1px solid #ddd;border-radius:8px;background:#f7f7f7;">
            <p style="margin:0 0 8px 0;font-weight:bold;">Your Portal Login</p>
            <p style="margin:0;">Email: ${escapeHtml(email)}</p>
            <p style="margin:0;">Temporary Password: <code>${escapeHtml(tempPassword)}</code></p>
            <p style="margin:8px 0 0 0;"><a href="${escapeHtml(portalUrl)}/login.html">${escapeHtml(portalUrl)}/login.html</a></p>
            <p style="margin:8px 0 0 0;color:#b45309;font-weight:bold;">⚠️ Please sign in and set your own password right away, then add your full name on your Account page.</p>
        </div>`
        : `<p>Sign in at <a href="${escapeHtml(portalUrl)}/login.html">${escapeHtml(portalUrl)}/login.html</a> with your email (${escapeHtml(email)}) and your current password. Forgot it? Use “Forgot password?” on the sign-in page.</p>`;
    return {
        subject: `You're enrolled: ${courseTitle}`,
        html: `
    <meta charset="UTF-8">
    <div style="${BASE_STYLE}">
        <p>Hi ${escapeHtml(firstNameOf(fullName))},</p>
        <p>You now have access to <strong>${escapeHtml(courseTitle)}</strong> on the CL Magno I.T. Solutions learning portal.</p>
        ${noteHtml}
        <p>It's self-paced: ${moduleCount ? `${moduleCount} modules, each with` : 'each module has'} a reading, downloadable templates and a short quiz. Go in order, at your own pace. The portal saves your progress and quiz scores.</p>
        <p><a href="${escapeHtml(courseUrl)}" style="display:inline-block;padding:10px 18px;background:#111;color:#fff;border-radius:8px;text-decoration:none;font-weight:bold;">Open the course</a></p>
        ${login}
        <p style="margin-top:24px;">Best regards,</p>
        <p style="margin:0;"><strong>Christopher Lloyd Magno</strong><br>
        Founder, CL Magno I.T. Solutions</p>
        <p style="margin-top:8px;color:#555;">0918-685-1819<br>02 8654 2970</p>
    </div>`
    };
}

// Progress reminder for a private self-paced training (admin-course-learners.js,
// action 'remind'). Never touches the password: learners who haven't signed in
// are pointed to their enrollment email or "Forgot password?".
//   next: { position, title } of the first module not yet completed, or null when all are done
//   returned: [{ position, title }] workplace assignments sent back for revision
function courseReminderEmail({ fullName, email, courseTitle, courseSlug, moduleCount, completed, next, returned, signedIn, note, portalUrl }) {
    const link = (position) => `${portalUrl}/course.html?slug=${encodeURIComponent(courseSlug)}${position ? `&module=${position}` : ''}`;
    const button = (href, label) => `<p><a href="${escapeHtml(href)}" style="display:inline-block;padding:10px 18px;background:#111;color:#fff;border-radius:8px;text-decoration:none;font-weight:bold;">${escapeHtml(label)}</a></p>`;
    const noteHtml = note ? `<p>${escapeHtml(note).replace(/\n/g, '<br>')}</p>` : '';
    const list = returned || [];
    const notStarted = !completed;

    let subject;
    let lead;
    if (!next) {
        subject = `Reminder: ${courseTitle}`;
        lead = `<p>You've completed all ${moduleCount} modules of <strong>${escapeHtml(courseTitle)}</strong>. Well done.</p>
        <p>If any workplace assignments are still unsubmitted, submit them in the portal so your coach can review them.</p>`;
    } else if (notStarted) {
        subject = `Reminder: start Module ${next.position} of ${courseTitle}`;
        lead = `<p>This is a friendly reminder that <strong>${escapeHtml(courseTitle)}</strong> is ready for you. Your first step is <strong>Module ${next.position}: ${escapeHtml(next.title)}</strong>.</p>
        <p>The module ends with your first workplace assignment: you apply what you learned to the IT project you're managing and submit it in the portal. Your coach reviews it and sends feedback.</p>`;
    } else {
        subject = `Reminder: continue with Module ${next.position} of ${courseTitle}`;
        lead = `<p>This is a friendly reminder to keep going in <strong>${escapeHtml(courseTitle)}</strong>. You've completed ${completed} of ${moduleCount} modules. Your next step is <strong>Module ${next.position}: ${escapeHtml(next.title)}</strong>.</p>`;
    }

    const returnedHtml = list.length
        ? `<div style="margin:20px 0;padding:14px 16px;border:1px solid #fecaca;border-radius:8px;background:#fef2f2;">
            <p style="margin:0 0 6px 0;font-weight:bold;">Returned for revision</p>
            <p style="margin:0 0 6px 0;">Your coach sent ${list.length === 1 ? 'this assignment' : 'these assignments'} back with feedback. Open the module to read it, revise and resubmit:</p>
            <ul style="margin:0;padding-left:20px;">${list.map((r) => `<li><a href="${escapeHtml(link(r.position))}">Module ${r.position}: ${escapeHtml(r.title)}</a></li>`).join('')}</ul>
        </div>`
        : '';

    const signIn = signedIn
        ? ''
        : `<p style="color:#555;">Sign in at <a href="${escapeHtml(portalUrl)}/login.html">${escapeHtml(portalUrl)}/login.html</a> with ${escapeHtml(email)} and the temporary password from your enrollment email. Can't find it? Use “Forgot password?” on the sign-in page.</p>`;

    return {
        subject,
        html: `
    <meta charset="UTF-8">
    <div style="${BASE_STYLE}">
        <p>Hi ${escapeHtml(firstNameOf(fullName))},</p>
        ${lead}
        ${noteHtml}
        ${returnedHtml}
        ${next ? button(link(next.position), notStarted ? `Start Module ${next.position}` : `Continue with Module ${next.position}`) : button(link(list.length ? list[0].position : null), 'Open the course')}
        ${signIn}
        <p style="margin-top:24px;">Best regards,</p>
        <p style="margin:0;"><strong>Christopher Lloyd Magno</strong><br>
        Founder, CL Magno I.T. Solutions</p>
        <p style="margin-top:8px;color:#555;">0918-685-1819<br>02 8654 2970</p>
    </div>`
    };
}

module.exports = { courseAccessEmail, courseReminderEmail, portalAccessEmail, passwordResetEmail, alumniWelcomeEmail, alumniAddedEmail, submissionReviewedEmail, plainTextEmailHtml, paymentReminderText, reservationReceivedEmail, welcomeEmail, cohortAddedEmail, scheduleUpdateEmail, bookPurchaseEmail, paymentReminderEmail, formatDateYMD, scheduleDaysAndTime, firstNameOf };
