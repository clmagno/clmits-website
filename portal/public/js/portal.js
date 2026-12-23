// Shared helpers for the student portal pages.

async function apiFetch(path, options) {
    const res = await fetch(`/.netlify/functions/${path}`, {
        credentials: 'same-origin',
        // Every call here carries session-specific state (role, subscription,
        // progress, etc.) -- never let the browser serve a stale copy from
        // its own HTTP cache instead of hitting the network.
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        ...options
    });
    let data = null;
    try {
        data = await res.json();
    } catch (err) {
        data = null;
    }
    return { ok: res.ok, status: res.status, data };
}

// Where to go after signing in or up: only a path on this site (never
// another origin, e.g. ?next=https://example.com or //example.com).
function safeNext(fallback) {
    const next = new URLSearchParams(window.location.search).get('next') || '';
    return /^\/(?![\/\\])/.test(next) ? next : fallback;
}

async function getSession() {
    const { ok, data } = await apiFetch('me');
    return ok ? data : null;
}

// Redirects to login if the visitor has no session. Returns the session when present.
// Absolute path (/login.html), not relative -- this file is shared by pages
// at different directory depths (root pages and admin/*), and a relative
// 'login.html' resolves against the CALLING page's own path, so from e.g.
// admin/cohorts.html it was landing on the nonexistent admin/login.html.
async function requireAuth() {
    const session = await getSession();
    if (!session) {
        const next = encodeURIComponent(window.location.pathname + window.location.search);
        window.location.href = `/login.html?next=${next}`;
        return null;
    }
    return session;
}

async function logout() {
    await apiFetch('auth-logout', { method: 'POST' });
    window.location.href = '/login.html';
}
