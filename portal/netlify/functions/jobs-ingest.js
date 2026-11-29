const { getDb } = require('./_lib/db');
const { ingestJobs } = require('./_lib/jobIngest');

// Scheduled daily (netlify.toml: 6:00 AM Manila). Netlify doesn't expose
// scheduled functions by URL in production; admins refresh on demand through
// admin-jobs.js instead, which runs the same ingestJobs().
exports.handler = async () => {
    const report = await ingestJobs(getDb());
    console.log('Job ingest report', JSON.stringify(report));
    return { statusCode: 200, body: JSON.stringify(report) };
};
