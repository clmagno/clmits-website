// When course content unlocks for a cohort: after the LAST class of that week has
// ended (Manila time), so learners only see what's already been discussed.
// Class dates come from _lib/schedule.js, which skips breaks (cohort_breaks),
// so a cancelled week doesn't unlock anything. cohort.breaks must be attached
// (schedule.withBreaks) for breaks to count.
// Completed cohorts see everything; an admin can unlock early (unlocked_through_week).
const { weekEndsAt } = require('./schedule');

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
