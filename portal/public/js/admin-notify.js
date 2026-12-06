// Admin bell: adds "Notifications" (with an unread badge) to the admin sidebar
// and mobile menu, or a floating bell on admin pages without a sidebar.
// Polls the unread count every minute and when the tab comes back into view.
(function () {
    if (window.__adminBell) return;
    window.__adminBell = true;
    const here = location.pathname.endsWith('/admin/notifications.html');
    const baseTitle = document.title;
    const badges = [];

    function badge() {
        const b = document.createElement('span');
        b.className = 'ml-2 hidden min-w-[1.25rem] rounded-full bg-red-600 px-1.5 py-0.5 text-center text-[11px] font-black leading-none text-white';
        badges.push(b);
        return b;
    }

    function addLinks() {
        const nav = document.querySelector('aside nav');
        const mobile = document.getElementById('mobileMenuPanel');
        if (nav && !nav.querySelector('[data-bell]')) {
            const a = document.createElement('a');
            a.href = 'notifications.html';
            a.dataset.bell = '1';
            a.className = `flex items-center justify-between rounded-lg px-3 py-2 ${here ? 'text-ink bg-paper' : 'text-gray-600 hover:bg-paper hover:text-ink'}`;
            a.innerHTML = '<span>🔔 Notifications</span>';
            a.appendChild(badge());
            const first = nav.querySelector('a');
            first ? first.after(a) : nav.prepend(a);
        }
        if (mobile && !mobile.querySelector('[data-bell]')) {
            const a = document.createElement('a');
            a.href = 'notifications.html';
            a.dataset.bell = '1';
            a.className = 'flex items-center rounded-lg px-2 py-1.5 hover:bg-paper';
            a.innerHTML = '<span>🔔 Notifications</span>';
            a.appendChild(badge());
            const first = mobile.querySelector('a');
            first ? first.after(a) : mobile.prepend(a);
        }
        if (!nav && !mobile) {
            const a = document.createElement('a');
            a.href = '/admin/notifications.html';
            a.dataset.bell = '1';
            a.title = 'Notifications';
            a.className = 'fixed bottom-5 right-5 z-50 flex items-center rounded-full border border-line bg-white px-4 py-3 text-sm font-black shadow-lg hover:bg-paper';
            a.innerHTML = '<span>🔔</span>';
            a.appendChild(badge());
            document.body.appendChild(a);
        }
    }

    async function refresh() {
        try {
            const res = await fetch('/.netlify/functions/admin-notifications?count=1', { credentials: 'same-origin', cache: 'no-store' });
            if (!res.ok) return;
            const { unread, pendingResets } = await res.json();
            const n = here ? 0 : unread;
            badges.forEach((b) => {
                b.textContent = n > 99 ? '99+' : String(n);
                b.classList.toggle('hidden', !n);
            });
            document.title = n ? `(${n}) ${baseTitle}` : baseTitle;
            window.dispatchEvent(new CustomEvent('admin-bell', { detail: { unread, pendingResets } }));
        } catch (err) { /* offline: try again next time */ }
    }

    function start() {
        addLinks();
        refresh();
        setInterval(refresh, 60 * 1000);
        document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
    window.adminBellRefresh = refresh;
})();
