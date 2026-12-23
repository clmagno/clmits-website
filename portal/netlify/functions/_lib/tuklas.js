const crypto = require('crypto');

// Tuklas Family: one price per family (any number of kids), 30 days per payment.
const PRICE_CENTAVOS = 29900; // PHP 299.00
const PERIOD_DAYS = 30;
const DESCRIPTION = 'Tuklas Family — 30 days (unlimited reviewers and lessons)';

const tuklasUrl = () => (process.env.TUKLAS_URL || 'https://tuklas.clmits.com').replace(/\/+$/, '');

// The same secret is set on both sites (TUKLAS_SHARED_SECRET). Without it
// nothing is signed, so Tuklas can't be opened from the portal.
function secret() {
    const s = process.env.TUKLAS_SHARED_SECRET;
    if (!s || s.length < 32) throw new Error('TUKLAS_SHARED_SECRET is not set (32+ characters).');
    return s;
}

const b64url = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function account(user) {
    return {
        sub: user.id,
        email: user.email,
        name: user.full_name || '',
        until: user.tuklas_until ? new Date(user.tuklas_until).toISOString() : null
    };
}

// A one-time sign-in link to Tuklas, good for two minutes.
function openUrl(user) {
    const payload = b64url(JSON.stringify({ ...account(user), exp: Math.floor(Date.now() / 1000) + 120 }));
    const sig = b64url(crypto.createHmac('sha256', secret()).update(payload).digest());
    return `${tuklasUrl()}/api/auth/portal?t=${payload}.${sig}`;
}

// Tell Tuklas about a new expiry right away (after a payment). Best effort:
// the next "Open Tuklas" carries the same information anyway.
async function pushEntitlement(user) {
    try {
        const body = JSON.stringify({ ...account(user), ts: Math.floor(Date.now() / 1000) });
        const sig = crypto.createHmac('sha256', secret()).update(body).digest('hex');
        const res = await fetch(`${tuklasUrl()}/api/partner/entitlement`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Tuklas-Signature': sig },
            body
        });
        if (!res.ok) console.error('Tuklas entitlement push failed', res.status, await res.text());
    } catch (err) {
        console.error('Tuklas entitlement push failed', err);
    }
}

module.exports = { PRICE_CENTAVOS, PERIOD_DAYS, DESCRIPTION, tuklasUrl, openUrl, pushEntitlement };
