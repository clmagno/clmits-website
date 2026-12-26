// Philippine holidays the admin should know about when a class falls on one.
// Only a WARNING on Admin -> Cohorts -> Schedule & breaks: nothing is skipped
// until the admin marks the date as "no class". Dates follow the usual
// proclamation pattern -- check the official proclamation each year (moved
// holidays and Eid dates are announced late, so Eid isn't listed).
// Add next year's dates here when the proclamation comes out.
const HOLIDAYS = {
    // 2026
    '2026-01-01': "New Year's Day",
    '2026-02-17': 'Chinese New Year',
    '2026-04-02': 'Maundy Thursday',
    '2026-04-03': 'Good Friday',
    '2026-04-04': 'Black Saturday',
    '2026-04-09': 'Araw ng Kagitingan',
    '2026-05-01': 'Labor Day',
    '2026-06-12': 'Independence Day',
    '2026-08-21': 'Ninoy Aquino Day',
    '2026-08-31': 'National Heroes Day',
    '2026-11-01': "All Saints' Day",
    '2026-11-02': "All Souls' Day",
    '2026-11-30': 'Bonifacio Day',
    '2026-12-08': 'Feast of the Immaculate Conception',
    '2026-12-24': 'Christmas Eve',
    '2026-12-25': 'Christmas Day',
    '2026-12-30': 'Rizal Day',
    '2026-12-31': "New Year's Eve",
    // 2027
    '2027-01-01': "New Year's Day",
    '2027-02-06': 'Chinese New Year',
    '2027-03-25': 'Maundy Thursday',
    '2027-03-26': 'Good Friday',
    '2027-03-27': 'Black Saturday',
    '2027-04-09': 'Araw ng Kagitingan',
    '2027-05-01': 'Labor Day',
    '2027-06-12': 'Independence Day',
    '2027-08-21': 'Ninoy Aquino Day',
    '2027-08-30': 'National Heroes Day',
    '2027-11-01': "All Saints' Day",
    '2027-11-02': "All Souls' Day",
    '2027-11-30': 'Bonifacio Day',
    '2027-12-08': 'Feast of the Immaculate Conception',
    '2027-12-24': 'Christmas Eve',
    '2027-12-25': 'Christmas Day',
    '2027-12-30': 'Rizal Day',
    '2027-12-31': "New Year's Eve"
};

function holidayOn(ymd) {
    return HOLIDAYS[ymd] || null;
}

module.exports = { HOLIDAYS, holidayOn };
