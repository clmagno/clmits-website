// Certificates of completion (migration 024).

const CERT_NO_RE = /^[A-Z0-9-]{4,40}$/;

function normalizeCertNo(raw) {
    const v = String(raw || '').trim().toUpperCase().replace(/\s+/g, '');
    if (!v) return { value: null };
    if (!CERT_NO_RE.test(v)) return { error: 'Certificate numbers use letters, digits, and dashes only (e.g. DEB202607001).' };
    return { value: v };
}

// Next free number for a cohort: <prefix><3-digit sequence>, after the
// highest one already issued with that prefix. null when the cohort has no
// prefix (then numbers are typed in by hand).
async function nextCertNo(sql, cohortId) {
    const [c] = await sql`select certificate_prefix from cohorts where id = ${cohortId}`;
    const prefix = c && c.certificate_prefix;
    if (!prefix) return null;
    const rows = await sql`select certificate_no from cohort_enrollments where certificate_no like ${prefix + '%'}`;
    const max = rows.reduce((m, r) => {
        const n = Number(r.certificate_no.slice(prefix.length));
        return Number.isInteger(n) ? Math.max(m, n) : m;
    }, 0);
    return `${prefix}${String(max + 1).padStart(3, '0')}`;
}

function verifyUrl(certNo) {
    const base = process.env.PORTAL_URL || 'https://portal.clmits.com';
    return `${base}/verify.html?no=${encodeURIComponent(certNo)}`;
}

module.exports = { normalizeCertNo, nextCertNo, verifyUrl };
