const { toDateString } = require('./dates');

// The ONE place a cohort's class dates come from (migration 032).
//
// A cohort meets on a fixed weekly pattern from start_date. Breaks
// (cohort_breaks: holidays, a cancelled week, typhoon days...) are skipped and
// the remaining classes slide forward, so every date derived from "week N"
// follows the classes that actually happen:
//   - class date shown on materials      classDate()
//   - activity due dates                 dueDate()    (day before the next class)
//   - content unlock                     weekEndsAt() (after the last class of the week)
//   - recording -> week                  weekForDate()
//   - review / final class               finalClassDate()
//   - Google Calendar series             recurrence() (UNTIL + EXDATE for skipped days)
//
// cohort: { start_date, schedule_type, duration_weeks, breaks?: [{ starts_on, ends_on, reason, message }] }
// All dates are Manila calendar dates 'YYYY-MM-DD'. Manila is UTC+8, no DST.

const PATTERNS = {
    weekend: { days: [6], start: [13, 0], end: [16, 0] },            // Saturday 1-4 PM
    weekday: { days: [2, 3, 5], start: [19, 0], end: [21, 0] }       // Tue/Wed/Fri 7-9 PM
};
const DOW_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

function pattern(cohort) {
    return PATTERNS[cohort.schedule_type] || PATTERNS.weekend;
}

function ymdToUtc(ymd) {
    const [y, m, d] = ymd.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
}

function addDays(ymd, n) {
    return new Date(ymdToUtc(ymd) + n * 86400000).toISOString().slice(0, 10);
}

function dayOfWeek(ymd) {
    return new Date(ymdToUtc(ymd)).getUTCDay();
}

// UTC instant of a Manila wall-clock time on a date.
function manilaInstant(ymd, [h, mi]) {
    return new Date(ymdToUtc(ymd) + ((h - 8) * 60 + mi) * 60000);
}

function todayManila(now = new Date()) {
    return new Date(now.getTime() + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

function normBreaks(cohort) {
    return (cohort.breaks || [])
        .map((b) => ({ ...b, starts_on: toDateString(b.starts_on), ends_on: toDateString(b.ends_on || b.starts_on) }))
        .sort((a, b) => a.starts_on.localeCompare(b.starts_on));
}

function breakOn(ymd, breaks) {
    return breaks.find((b) => ymd >= b.starts_on && ymd <= b.ends_on) || null;
}

// Every class, in order: [{ ymd, week }], plus the pattern days that were
// skipped because of a break: [{ ymd, reason }].
function buildSchedule(cohort) {
    const p = pattern(cohort);
    const breaks = normBreaks(cohort);
    const perWeek = p.days.length;
    const total = Math.max(1, Number(cohort.duration_weeks) || 12) * perWeek;
    const classes = [];
    const skipped = [];
    let ymd = toDateString(cohort.start_date);
    for (let guard = 0; classes.length < total && guard < 1500; guard++, ymd = addDays(ymd, 1)) {
        if (!p.days.includes(dayOfWeek(ymd))) continue;
        const b = breakOn(ymd, breaks);
        if (b) { skipped.push({ ymd, reason: b.reason || 'No class' }); continue; }
        classes.push({ ymd, week: Math.floor(classes.length / perWeek) + 1 });
    }
    const weeks = [];
    for (const c of classes) {
        if (!weeks[c.week - 1]) weeks[c.week - 1] = { week: c.week, dates: [] };
        weeks[c.week - 1].dates.push(c.ymd);
    }
    return { classes, weeks, skipped, breaks, perWeek, pattern: p };
}

function weekInfo(cohort, week) {
    const s = buildSchedule(cohort);
    const w = Math.min(Math.max(1, week), s.weeks.length);
    return { s, w: s.weeks[w - 1] };
}

// First class of week N.
function classDate(cohort, week) {
    if (!week) return null;
    return weekInfo(cohort, week).w.dates[0];
}

// When the last class of week N ends (content for that week unlocks then).
function weekEndsAt(cohort, week) {
    const { s, w } = weekInfo(cohort, week);
    return manilaInstant(w.dates[w.dates.length - 1], s.pattern.end);
}

// Week N's activity is due the day before the next week's first class -- so a
// break right after week N gives students the whole break. The final week is
// due 6 days after its first class (the day before it would have met again).
// A cohort catch-up deadline (migration 034) pushes weeks 1..throughWeek to
// that date when it's later than their usual one.
function dueDate(cohort, week) {
    if (!week) return null;
    const s = buildSchedule(cohort);
    const usual = week < s.weeks.length
        ? addDays(s.weeks[week].dates[0], -1)
        : addDays(s.weeks[s.weeks.length - 1].dates[0], 6);
    const cu = cohort.catchup;
    if (cu && cu.dueOn && week <= cu.throughWeek && cu.dueOn > usual) return cu.dueOn;
    return usual;
}

// Which week a dated item (a recording) belongs to: the latest week that had
// started by that date. Before the first class -> null.
function weekForDate(cohort, ymd) {
    const s = buildSchedule(cohort);
    if (!s.weeks.length || ymd < s.weeks[0].dates[0]) return null;
    let found = 1;
    for (const w of s.weeks) if (w.dates[0] <= ymd) found = w.week;
    return found;
}

function finalClassDate(cohort) {
    const s = buildSchedule(cohort);
    return s.classes.length ? s.classes[s.classes.length - 1].ymd : toDateString(cohort.start_date);
}

// The next class that hasn't ended yet, or null when the cohort is over.
function nextClass(cohort, now = new Date()) {
    const s = buildSchedule(cohort);
    const c = s.classes.find((x) => manilaInstant(x.ymd, s.pattern.end) > now);
    return c ? { ...c, startsAt: manilaInstant(c.ymd, s.pattern.start).toISOString() } : null;
}

// The first class held after a given date.
function firstClassAfter(cohort, ymd) {
    const s = buildSchedule(cohort);
    const c = s.classes.find((x) => x.ymd > ymd);
    return c || null;
}

// Breaks students should hear about now: running, or starting within `aheadDays`.
// Each: { id, reason, message, starts_on, ends_on, skipped: [ymd], resumes: { ymd, week } | null }
function breakNotices(cohort, now = new Date(), aheadDays = 21) {
    const s = buildSchedule(cohort);
    const today = todayManila(now);
    const horizon = addDays(today, aheadDays);
    return s.breaks
        .filter((b) => b.ends_on >= today && b.starts_on <= horizon)
        .map((b) => ({
            id: b.id,
            reason: b.reason || 'No class',
            message: b.message || null,
            starts_on: b.starts_on,
            ends_on: b.ends_on,
            skipped: s.skipped.filter((x) => x.ymd >= b.starts_on && x.ymd <= b.ends_on).map((x) => x.ymd),
            resumes: firstClassAfter(cohort, b.ends_on)
        }))
        .filter((n) => n.skipped.length);
}

// Google Calendar recurrence for the class series: the weekly rule up to the
// (shifted) final class, minus every skipped day.
function recurrence(cohort) {
    const s = buildSchedule(cohort);
    const byday = s.pattern.days.map((d) => DOW_CODES[d]).join(',');
    const final = finalClassDate(cohort).replace(/-/g, '');
    const out = [`RRULE:FREQ=WEEKLY;BYDAY=${byday};UNTIL=${final}T155959Z`]; // 23:59:59 Manila
    if (s.skipped.length) {
        const [h, mi] = s.pattern.start;
        const t = `T${String(h).padStart(2, '0')}${String(mi).padStart(2, '0')}00`;
        out.push(`EXDATE;TZID=Asia/Manila:${s.skipped.map((x) => x.ymd.replace(/-/g, '') + t).join(',')}`);
    }
    return out;
}

// Attach each cohort's breaks (one query for many cohorts). Returns the same objects.
async function withBreaks(sql, cohorts) {
    const list = (Array.isArray(cohorts) ? cohorts : [cohorts]).filter(Boolean);
    if (!list.length) return cohorts;
    const ids = list.map((c) => c.id);
    const rows = await sql`
        select id, cohort_id, starts_on, ends_on, reason, message
        from cohort_breaks where cohort_id = any(${ids}) order by starts_on
    `;
    for (const c of list) c.breaks = rows.filter((r) => r.cohort_id === c.id);
    // The catch-up deadline rides along, so every dueDate() caller sees it.
    const cu = await sql`select id, catchup_due_on, catchup_through_week from cohorts where id = any(${ids})`;
    for (const c of list) {
        const r = cu.find((x) => x.id === c.id);
        c.catchup = r && r.catchup_due_on && r.catchup_through_week
            ? { dueOn: toDateString(r.catchup_due_on), throughWeek: r.catchup_through_week }
            : null;
    }
    return cohorts;
}

module.exports = {
    buildSchedule, classDate, weekEndsAt, dueDate, weekForDate, finalClassDate, nextClass,
    firstClassAfter, breakNotices, recurrence, withBreaks, addDays, todayManila, manilaInstant, dayOfWeek, PATTERNS
};
