// Which job skills each bootcamp teaches, using the canonical names from
// jobSkills.js. Drives the public job board's "Learn these skills" hints:
// a posting asking for Python + Airflow points people at the Cloud + DE
// Track. Keep in step with the curricula on clmits.com (Cloud + DE matches
// its 12 graded activities).

const PROGRAMS = [
    {
        slug: 'cloud-de-bundle',
        title: 'Cloud + Data Engineering Track',
        skills: ['Python', 'SQL', 'PostgreSQL', 'Database Design', 'Data Modeling', 'Pandas', 'ETL', 'APIs', 'JSON',
            'Cloud', 'GCP', 'IAM', 'BigQuery', 'Snowflake', 'Data Warehousing', 'Dashboarding', 'Airflow',
            'Orchestration', 'Spark', 'PySpark', 'Docker', 'Data Engineering', 'Git']
    },
    {
        slug: 'gcp-bootcamp',
        title: 'GCP Associate Cloud Engineer Bootcamp',
        skills: ['Cloud', 'GCP', 'IAM', 'Linux']
    },
    {
        slug: 'python-automation',
        title: 'Python Automation for IT & Ops',
        skills: ['Python', 'APIs', 'JSON', 'Linux']
    },
    {
        slug: 'sql-foundations',
        title: 'SQL Foundations',
        skills: ['SQL', 'Database Design']
    }
];

// The programs that teach the most of a job's skills (at least one), best
// first -- ties go to the more focused (smaller) program.
function programsForJob(jobSkills, limit = 2) {
    return PROGRAMS
        .map((p) => ({ slug: p.slug, title: p.title, covers: jobSkills.filter((s) => p.skills.includes(s)), size: p.skills.length }))
        .filter((p) => p.covers.length)
        .sort((a, b) => (b.covers.length - a.covers.length) || (a.size - b.size))
        .slice(0, limit)
        .map(({ slug, title, covers }) => ({ slug, title, covers }));
}

module.exports = { PROGRAMS, programsForJob };
