// A student's skill profile, from graded work (migration 019):
//   verified -- skills of activities graded at 70%+ of their max points
//   learning -- skills their bootcamp's activities cover that aren't verified
//               yet (what they'll have by the end of the track)
const PASS_RATIO = 0.7;

async function studentSkills(sql, userId) {
    const verifiedRows = await sql`
        select distinct unnest(a.skills) as skill
        from submissions s join activities a on a.id = s.activity_id
        where s.user_id = ${userId} and s.status = 'graded' and s.score >= a.max_points * ${PASS_RATIO}
    `;
    const trackRows = await sql`
        select distinct unnest(a.skills) as skill
        from cohort_enrollments ce
        join cohorts co on co.id = ce.cohort_id
        join activities a on a.course_id = co.course_id
        where ce.user_id = ${userId} and ce.status = 'active' and co.completed_on is null
    `;
    // A completed bootcamp (with a certificate) counts as proof of its skills,
    // e.g. Batch 1 alumni who finished before graded activities existed.
    const completedRows = await sql`
        select distinct unnest(a.skills) as skill
        from cohort_enrollments ce
        join cohorts co on co.id = ce.cohort_id
        join activities a on a.course_id = co.course_id
        where ce.user_id = ${userId} and ce.status = 'active' and co.completed_on is not null and ce.certificate_no is not null
    `;
    const verified = [...new Set([...verifiedRows, ...completedRows].map((r) => r.skill))].sort();
    const verifiedSet = new Set(verified);
    const learning = trackRows.map((r) => r.skill).filter((s) => !verifiedSet.has(s)).sort();
    return { verified, learning };
}

// Share of a job's skills the student has: now, and after finishing the track.
function matchJob(jobSkills, profile) {
    if (!jobSkills.length) return { now: 0, after: 0 };
    const now = new Set(profile.verified);
    const after = new Set([...profile.verified, ...profile.learning]);
    const pct = (set) => Math.round((jobSkills.filter((s) => set.has(s)).length / jobSkills.length) * 100);
    return { now: pct(now), after: pct(after) };
}

module.exports = { studentSkills, matchJob, PASS_RATIO };
