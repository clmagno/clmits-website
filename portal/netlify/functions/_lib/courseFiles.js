const { toDateString } = require('./dates');

// When course content unlocks for a cohort: after the LAST class of that week has
// ended (Manila time), so learners only see what's already been discussed.
//   weekend cohorts: one class a week, Saturday 1:00-4:00 PM
//   weekday cohorts: three classes a week (Tue/Wed/Fri), 7:00-9:00 PM
// Completed cohorts see everything; an admin can unlock early (unlocked_through_week).
const END = { weekend: [16, 0], weekday: [21, 0] };
const WEEKDAY_DAYS = [2, 3, 5]; // Tue, Wed, Fri

function ymdParts(d) {
    const [y, m, day] = toDateString(d).split('-').map(Number);
    return [y, m, day];
}

// Date (UTC instant) when the last class of `week` ends.
function weekEndsAt(cohort, week) {
    const [y, m, d] = ymdParts(cohort.start_date);
    const [h, mi] = END[cohort.schedule_type] || END.weekend;
    let day;
    if (cohort.schedule_type === 'weekday') {
        // Walk forward from the first class collecting class days; week N = classes 3N-2..3N.
        const need = 3 * week;
        let count = 0;
        let offset = 0;
        for (; offset < 400; offset++) {
            const dow = new Date(Date.UTC(y, m - 1, d + offset)).getUTCDay();
            if (WEEKDAY_DAYS.includes(dow)) count += 1;
            if (count === need) break;
        }
        day = d + offset;
    } else {
        day = d + 7 * (week - 1);
    }
    return new Date(Date.UTC(y, m - 1, day, h - 8, mi)); // Manila is UTC+8
}

function isReleased(cohort, releaseWeek, now = new Date()) {
    if (cohort.completed_on) return true;
    if (cohort.unlocked_through_week && releaseWeek <= cohort.unlocked_through_week) return true;
    const capped = Math.min(releaseWeek, cohort.duration_weeks || releaseWeek);
    return now >= weekEndsAt(cohort, capped);
}

// Release moment shown to learners ("unlocks after the Dec 19 class").
function releaseAt(cohort, releaseWeek) {
    return weekEndsAt(cohort, Math.min(releaseWeek, cohort.duration_weeks || releaseWeek));
}

module.exports = { weekEndsAt, isReleased, releaseAt };
