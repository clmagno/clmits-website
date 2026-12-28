const { toDateString } = require('./dates');
const { getAccessToken, getConnectedAccount, scheduleBlock, toLocalDateTime, CALENDAR_API_BASE, TIME_ZONE } = require('./googleCalendar');
const { recurrence, withBreaks } = require('./schedule');

// Keeps Google in step with a cohort's roster, using the connected admin Google
// account (admin-google-auth-*):
//   - Calendar: every active student is a guest on the cohort's recurring class
//     event, so THEIR calendar (Google, Outlook, Apple...) reminds them before
//     each class -- 30 min, 1 hour, whatever they set. Guests can't see each other.
//   - Drive: every active student can VIEW the cohort's private sync folder, so
//     recordings play inside the portal while the folder stays private. Students
//     who leave lose access. Only permissions the portal added are ever removed.
// A student's Google account = users.google_email, else their login email.
const DRIVE = 'https://www.googleapis.com/drive/v3/files';
const RETRY_FAILED_AFTER_MS = 24 * 3600 * 1000;

async function gfetch(token, url, opts = {}) {
    const res = await fetch(url, { ...opts, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(opts.headers || {}) } });
    const text = await res.text();
    let json = {};
    try { json = text ? JSON.parse(text) : {}; } catch (err) { json = {}; }
    if (!res.ok) {
        const err = new Error((json.error && json.error.message) || `Google API error ${res.status}`);
        err.statusCode = res.status;
        throw err;
    }
    return json;
}

async function rosterEmails(sql, cohortId) {
    const rows = await sql`
        select distinct lower(coalesce(nullif(trim(u.google_email), ''), u.email)) as email
        from cohort_enrollments ce join users u on u.id = ce.user_id
        where ce.cohort_id = ${cohortId} and ce.status = 'active'
        union
        -- Facilitators teach the class: same invite and folder access (migration 033).
        -- Admins are skipped: they run the Google account that owns the event
        -- and the folders, so sharing with them would only error or re-invite.
        select lower(coalesce(nullif(trim(u.google_email), ''), u.email))
        from cohort_facilitators cf join users u on u.id = cf.user_id
        where cf.cohort_id = ${cohortId} and u.deactivated_at is null and u.role = 'instructor'
    `;
    return rows.map((r) => r.email).filter(Boolean).sort();
}

// Creates the recurring class event for a cohort that doesn't have one yet.
// Keeps an existing Meet link if the cohort already has one; otherwise asks
// Google to make a new Meet link.
async function createEventFor(sql, token, cohort) {
    const { start, end } = scheduleBlock(cohort.schedule_type);
    const startYmd = toDateString(cohort.start_date);
    const title = `${cohort.course_title} — ${cohort.name}`;
    const payload = {
        summary: title,
        description: `Live class: ${title}.\nClass materials and recordings: ${process.env.PORTAL_URL || 'https://portal.clmits.com'}/dashboard.html${cohort.meet_link ? `\nJoin: ${cohort.meet_link}` : ''}`,
        start: { dateTime: toLocalDateTime(startYmd, start), timeZone: TIME_ZONE },
        end: { dateTime: toLocalDateTime(startYmd, end), timeZone: TIME_ZONE },
        recurrence: recurrence(cohort), // skips break days (cohort_breaks)
        guestsCanSeeOtherGuests: false,
        guestsCanInviteOthers: false
    };
    let url = `${CALENDAR_API_BASE}/calendars/primary/events`;
    if (cohort.meet_link) {
        payload.location = cohort.meet_link;
    } else {
        payload.conferenceData = { createRequest: { requestId: `cohort-${cohort.id}-${Date.now()}`, conferenceSolutionKey: { type: 'hangoutsMeet' } } };
        url += '?conferenceDataVersion=1';
    }
    const ev = await gfetch(token, url, { method: 'POST', body: JSON.stringify(payload) });
    const video = ev.conferenceData && (ev.conferenceData.entryPoints || []).find((e) => e.entryPointType === 'video');
    const meetLink = cohort.meet_link || ev.hangoutLink || (video && video.uri) || null;
    const applied = (cohort.breaks || []).length ? payload.recurrence.join('\n') : null;
    await sql`update cohorts set google_calendar_event_id = ${ev.id}, meet_link = ${meetLink}, calendar_schedule = ${applied} where id = ${cohort.id}`;
    cohort.calendar_schedule = applied;
    return { eventId: ev.id, meetLink };
}

// Guests on the event = the roster. Invites go out only to people being added;
// people removed get a cancellation. Existing guests keep their RSVP.
async function syncCalendar(token, eventId, emails) {
    const base = `${CALENDAR_API_BASE}/calendars/primary/events/${encodeURIComponent(eventId)}`;
    const ev = await gfetch(token, base);
    const current = (ev.attendees || []).filter((a) => !a.organizer && !a.resource);
    const want = new Set(emails);
    const have = new Set(current.map((a) => String(a.email).toLowerCase()));
    const added = emails.filter((e) => !have.has(e));
    const removed = [...have].filter((e) => !want.has(e));
    if (!added.length && !removed.length) return { added: 0, removed: 0, guests: emails.length };
    const attendees = [
        ...current.filter((a) => want.has(String(a.email).toLowerCase())),
        ...added.map((email) => ({ email }))
    ];
    await gfetch(token, `${base}?sendUpdates=all`, {
        method: 'PATCH',
        body: JSON.stringify({ attendees, guestsCanSeeOtherGuests: false, guestsCanInviteOthers: false })
    });
    return { added: added.length, removed: removed.length, guests: emails.length };
}

// The class series follows the schedule: skipped days (breaks) are removed and
// the series runs to the shifted final class. Guests get Google's "updated
// invitation", so their own calendar reminders stop firing on no-class days.
// No-op when nothing changed. A cohort that never had a break keeps its
// original COUNT rule (avoids sending everyone a pointless update).
async function syncCalendarSchedule(sql, token, eventId, cohort) {
    const want = recurrence(cohort).join('\n');
    let applied = cohort.calendar_schedule;
    if (applied === undefined) {
        const [row] = await sql`select calendar_schedule from cohorts where id = ${cohort.id}`;
        applied = row ? row.calendar_schedule : null;
    }
    // Compare with what the portal last sent (not Google's copy, which Google may
    // reformat) so this never patches -- and re-notifies guests -- in a loop.
    if (!(cohort.breaks || []).length && !applied) return { changed: false };
    if (applied === want) return { changed: false };
    const base = `${CALENDAR_API_BASE}/calendars/primary/events/${encodeURIComponent(eventId)}`;
    await gfetch(token, `${base}?sendUpdates=all`, { method: 'PATCH', body: JSON.stringify({ recurrence: want.split('\n') }) });
    await sql`update cohorts set calendar_schedule = ${want} where id = ${cohort.id}`;
    cohort.calendar_schedule = want;
    return { changed: true, recurrence: want.split('\n') };
}

async function grantDrive(token, folderId, email) {
    const url = (notify) => `${DRIVE}/${folderId}/permissions?supportsAllDrives=true&sendNotificationEmail=${notify}`;
    const body = JSON.stringify({ type: 'user', role: 'reader', emailAddress: email });
    try {
        return await gfetch(token, url(false), { method: 'POST', body });
    } catch (err) {
        // Drive insists on an email when sharing with an address that has no Google account.
        if (err.statusCode === 400 && /notif/i.test(err.message)) return gfetch(token, url(true), { method: 'POST', body });
        throw err;
    }
}

async function syncDrive(sql, token, cohort, emails) {
    const grants = await sql`select email, drive_permission_id, error, updated_at from cohort_access_grants where cohort_id = ${cohort.id}`;
    const byEmail = new Map(grants.map((g) => [g.email, g]));
    const want = new Set(emails);
    let added = 0;
    let removed = 0;
    const failed = [];
    for (const email of emails) {
        const g = byEmail.get(email);
        if (g && g.drive_permission_id) continue;
        if (g && g.error && Date.now() - new Date(g.updated_at).getTime() < RETRY_FAILED_AFTER_MS) { failed.push(email); continue; }
        try {
            const perm = await grantDrive(token, cohort.sync_folder_id, email);
            await sql`
                insert into cohort_access_grants (cohort_id, email, drive_permission_id, error, updated_at)
                values (${cohort.id}, ${email}, ${perm.id}, null, now())
                on conflict (cohort_id, email) do update set drive_permission_id = excluded.drive_permission_id, error = null, updated_at = now()
            `;
            added += 1;
        } catch (err) {
            failed.push(email);
            await sql`
                insert into cohort_access_grants (cohort_id, email, drive_permission_id, error, updated_at)
                values (${cohort.id}, ${email}, null, ${String(err.message).slice(0, 300)}, now())
                on conflict (cohort_id, email) do update set error = excluded.error, updated_at = now()
            `;
        }
    }
    for (const g of grants) {
        if (want.has(g.email)) continue;
        if (g.drive_permission_id) {
            try {
                await gfetch(token, `${DRIVE}/${cohort.sync_folder_id}/permissions/${g.drive_permission_id}?supportsAllDrives=true`, { method: 'DELETE' });
            } catch (err) {
                if (err.statusCode !== 404) throw err; // already gone is fine
            }
        }
        await sql`delete from cohort_access_grants where cohort_id = ${cohort.id} and email = ${g.email}`;
        removed += 1;
    }
    return { added, removed, viewers: emails.length - failed.length, failed };
}

// cohort needs: id, name, course_title, start_date, schedule_type, duration_weeks,
// meet_link, google_calendar_event_id, sync_folder_id. createEvent: make the
// calendar series if missing (only when asked from the admin page).
async function syncClassAccess(sql, cohort, { createEvent = false } = {}) {
    const out = { ok: true, calendar: null, drive: null };
    try {
        if (!(await getConnectedAccount())) throw new Error('Google isn’t connected yet (Admin → Cohorts → Connect Google).');
        const token = await getAccessToken();
        const emails = await rosterEmails(sql, cohort.id);

        if (!cohort.breaks) await withBreaks(sql, cohort);
        let eventId = cohort.google_calendar_event_id;
        if (!eventId && createEvent) eventId = (await createEventFor(sql, token, cohort)).eventId;
        if (eventId) {
            try {
                out.calendar = await syncCalendar(token, eventId, emails);
                out.calendar.schedule = await syncCalendarSchedule(sql, token, eventId, cohort);
            } catch (err) { out.ok = false; out.calendar = { error: err.message }; }
        }
        if (cohort.sync_folder_id) {
            try { out.drive = await syncDrive(sql, token, cohort, emails); }
            catch (err) { out.ok = false; out.drive = { error: err.message }; }
        }
        const errors = [out.calendar && out.calendar.error && `Calendar: ${out.calendar.error}`, out.drive && out.drive.error && `Drive: ${out.drive.error}`].filter(Boolean);
        await sql`update cohorts set access_synced_at = now(), access_sync_error = ${errors.length ? errors.join(' · ') : null} where id = ${cohort.id}`;
    } catch (err) {
        out.ok = false;
        out.error = err.message;
        await sql`update cohorts set access_synced_at = now(), access_sync_error = ${String(err.message).slice(0, 500)} where id = ${cohort.id}`;
    }
    return out;
}

async function loadCohort(sql, cohortId) {
    const [c] = await sql`
        select co.id, co.name, co.start_date, co.schedule_type, co.duration_weeks, co.meet_link,
               co.google_calendar_event_id, co.calendar_schedule, co.sync_folder_id, c.title as course_title
        from cohorts co join courses c on c.id = co.course_id where co.id = ${cohortId}
    `;
    if (c) await withBreaks(sql, c);
    return c || null;
}

// The sync folder is changing: take back every viewer permission the portal
// added on the OLD folder (students must not keep access to it), and forget
// them so the next sync grants the new folder. Throws if Google refuses, so
// the caller doesn't switch folders while old access is still open.
async function revokeFolderGrants(sql, cohortId, oldFolderId) {
    const grants = await sql`select email, drive_permission_id from cohort_access_grants where cohort_id = ${cohortId}`;
    if (!grants.length) return 0;
    if (!oldFolderId || !(await getConnectedAccount())) {
        await sql`delete from cohort_access_grants where cohort_id = ${cohortId}`;
        return 0;
    }
    const token = await getAccessToken();
    let revoked = 0;
    for (const g of grants) {
        if (g.drive_permission_id) {
            try {
                await gfetch(token, `${DRIVE}/${oldFolderId}/permissions/${g.drive_permission_id}?supportsAllDrives=true`, { method: 'DELETE' });
                revoked += 1;
            } catch (err) {
                if (err.statusCode !== 404) throw err; // already gone is fine
            }
        }
        await sql`delete from cohort_access_grants where cohort_id = ${cohortId} and email = ${g.email}`;
    }
    return revoked;
}

// For enrollment changes: best effort, never throws (the admin action already succeeded).
async function syncClassAccessQuietly(sql, cohortId) {
    try {
        if (!(await getConnectedAccount())) return null;
        const c = await loadCohort(sql, cohortId);
        return c ? await syncClassAccess(sql, c) : null;
    } catch (err) {
        console.error('Class access sync failed', err);
        return null;
    }
}

module.exports = { syncCalendarSchedule, syncClassAccess, syncClassAccessQuietly, revokeFolderGrants, loadCohort, rosterEmails };
