// "Reminders" panel (admin/cohorts.html and facilitator.html), cohort-reminders.js.
// Shows every student with projects still to submit, lets you preview and send
// a reminder email, and turns the daily automatic reminders on or off.
(function () {
    const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const day = (ymd) => { if (!ymd) return ''; const [, m, d] = ymd.split('-').map(Number); return `${MON[m - 1]} ${d}`; };
    const when = (iso) => iso ? new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '';
    const KIND = { manual: 'sent by hand', due_soon: 'due-soon reminder', overdue: 'overdue reminder' };
    const AUTO = { due_soon: 'due soon', overdue: 'overdue' };

    function rowHtml(s) {
        const overdue = s.pending.filter((p) => p.overdue).length;
        const items = s.pending.map((p) => `<span class="mr-1 inline-block rounded px-1.5 py-0.5 text-[10px] font-black ${p.overdue ? 'bg-red-100 text-red-700' : 'bg-gray-100 text-gray-600'}" title="${esc(p.title)}${p.returned ? ' (sent back for revision)' : ''}">W${p.week}${p.returned ? ' ↺' : ''} · ${p.overdue ? 'was due' : 'due'} ${day(p.due)}</span>`).join('');
        return `
            <label class="flex flex-wrap items-start gap-3 rounded-lg border border-line bg-white px-3 py-2 text-sm ${s.pending.length ? '' : 'opacity-60'}">
                <input type="checkbox" data-rem-user="${s.id}" ${s.pending.length ? 'checked' : 'disabled'} class="mt-1">
                <span class="min-w-0 flex-1">
                    <span class="font-bold">${esc(s.fullName || s.email)}</span> <span class="text-xs text-gray-500">${esc(s.email)}</span>
                    <span class="block text-xs ${s.pending.length ? (overdue ? 'text-red-600' : 'text-gray-600') : 'text-emerald-700'}">${s.pending.length ? `${s.pending.length} to submit${overdue ? `, ${overdue} past due` : ''}` : 'All caught up ✓'}</span>
                    ${items ? `<span class="mt-1 block">${items}</span>` : ''}
                </span>
                <span class="text-right text-[11px] text-gray-500">
                    ${s.lastReminder ? `Last reminded ${when(s.lastReminder.at)}<br>(${KIND[s.lastReminder.kind] || s.lastReminder.kind})` : 'Never reminded'}
                    ${s.autoToday ? `<br><b class="text-signal">Auto ${AUTO[s.autoToday]} reminder at 9 AM</b>` : ''}
                    ${s.lastSeenAt ? '' : '<br><span class="text-amber-700">hasn’t signed in yet</span>'}
                </span>
            </label>`;
    }

    function panelHtml(d) {
        const withWork = d.students.filter((s) => s.pending.length);
        return `
            <div class="rounded-lg border border-line bg-paper p-4">
                <div class="flex flex-wrap items-center justify-between gap-2">
                    <p class="text-xs font-black uppercase tracking-wide text-gray-500">Project reminders</p>
                    <label class="flex items-center gap-2 text-xs font-bold ${d.cohort.completed ? 'opacity-50' : ''}">
                        <input type="checkbox" data-rem-auto ${d.autoReminders ? 'checked' : ''} ${d.cohort.completed ? 'disabled' : ''}>
                        Automatic reminders
                    </label>
                </div>
                <p class="mt-1 text-[11px] text-gray-600">${d.cohort.completed ? 'This cohort is completed, so no reminders are sent.' : `Automatic: every day at 9 AM, students with pending projects are emailed ${d.rules.dueSoonDays} days before a due date, the day after a missed one, and every ${d.rules.overdueEveryDays} days while anything is past due. At most one email every ${d.rules.minGapDays} days per student, counting break emails.`}</p>
                <p class="mt-1 text-[11px] text-gray-600">Pending = projects from weeks already taught that aren’t submitted yet, or were sent back for revision (↺).</p>
                <div class="mt-3 space-y-2">${d.students.length ? d.students.map(rowHtml).join('') : '<p class="text-sm text-gray-500">No active students.</p>'}</div>
                ${withWork.length && !d.cohort.completed ? `
                <label class="mt-3 block text-[11px] font-bold">Add a personal note (optional, shown at the top of the email)
                    <textarea data-rem-note rows="2" maxlength="2000" placeholder="e.g. Finish what you can before Saturday so we can review it together in class." class="mt-1 w-full rounded-lg border border-gray-300 px-2 py-1.5 text-xs"></textarea></label>
                <div class="mt-2 flex flex-wrap items-center gap-2">
                    <button type="button" data-rem-preview class="rounded-lg border border-line bg-white px-3 py-1.5 text-xs font-black hover:bg-paper">Preview email</button>
                    <button type="button" data-rem-send class="rounded-lg bg-ink px-3 py-1.5 text-xs font-black text-white hover:brightness-110 disabled:opacity-60">Send reminder to selected</button>
                    <p data-rem-result class="text-xs font-bold"></p>
                </div>
                <div data-rem-previewbox class="mt-3 hidden max-h-96 overflow-y-auto rounded-lg border border-line bg-white p-3 text-xs"></div>` : ''}
            </div>`;
    }

    async function initRemindersPanel(slot, cohortId) {
        slot.innerHTML = '<p class="text-sm text-gray-500">Loading…</p>';
        const { ok, data } = await apiFetch(`cohort-reminders?cohortId=${encodeURIComponent(cohortId)}`);
        if (!ok) { slot.innerHTML = `<p class="text-sm font-bold text-red-600">${esc((data && data.error) || 'Could not load reminders.')}</p>`; return; }
        render(slot, cohortId, data);
    }

    function render(slot, cohortId, d, flash) {
        slot.innerHTML = panelHtml(d);
        if (flash) {
            const p = document.createElement('p');
            p.className = `mt-2 text-xs font-bold ${flash.bad ? 'text-amber-700' : 'text-emerald-700'}`;
            p.textContent = flash.text;
            slot.firstElementChild.prepend(p);
        }
        const post = (body) => apiFetch('cohort-reminders', { method: 'POST', body: JSON.stringify({ cohortId, ...body }) });
        const selected = () => [...slot.querySelectorAll('[data-rem-user]:checked')].map((x) => x.dataset.remUser);
        const note = () => { const n = slot.querySelector('[data-rem-note]'); return n ? n.value : ''; };
        const out = slot.querySelector('[data-rem-result]');

        slot.querySelector('[data-rem-auto]').addEventListener('change', async (e) => {
            const r = await post({ action: 'auto', enabled: e.target.checked });
            if (!r.ok) { e.target.checked = !e.target.checked; alert((r.data && r.data.error) || 'Could not save.'); return; }
            render(slot, cohortId, r.data, { text: e.target.checked ? 'Automatic reminders on ✓' : 'Automatic reminders off.' });
        });
        const prev = slot.querySelector('[data-rem-preview]');
        if (prev) prev.addEventListener('click', async () => {
            const ids = selected();
            if (!ids.length) { out.textContent = 'Pick at least one student.'; out.className = 'text-xs font-bold text-red-600'; return; }
            const r = await post({ action: 'send', userIds: ids, note: note(), dryRun: true });
            if (!r.ok) { out.textContent = (r.data && r.data.error) || 'Could not preview.'; out.className = 'text-xs font-bold text-red-600'; return; }
            const first = r.data.preview[0];
            const box = slot.querySelector('[data-rem-previewbox]');
            box.innerHTML = first ? `<p class="font-black">${esc(first.subject)}</p><p class="text-gray-500">To ${r.data.count} student(s). Sample for ${esc(first.email)}:</p><div class="mt-2 border-t border-line pt-2">${first.html}</div>` : 'Nobody selected has pending projects.';
            box.classList.remove('hidden');
        });
        const send = slot.querySelector('[data-rem-send]');
        if (send) send.addEventListener('click', async () => {
            const ids = selected();
            if (!ids.length) { out.textContent = 'Pick at least one student.'; out.className = 'text-xs font-bold text-red-600'; return; }
            if (!confirm(`Email a project reminder to ${ids.length} student${ids.length === 1 ? '' : 's'} now?`)) return;
            send.disabled = true;
            out.textContent = 'Sending…'; out.className = 'text-xs font-bold text-gray-500';
            const r = await post({ action: 'send', userIds: ids, note: note() });
            if (!r.ok) { send.disabled = false; out.textContent = (r.data && r.data.error) || 'Could not send.'; out.className = 'text-xs font-bold text-red-600'; return; }
            const failed = r.data.emailed.filter((x) => !x.sent);
            render(slot, cohortId, r.data, failed.length
                ? { text: `${r.data.emailed.length - failed.length} emailed, ${failed.length} failed: ${failed.map((x) => x.email).join(', ')}`, bad: true }
                : { text: `Reminder emailed to ${r.data.emailed.length} student(s) ✓` });
        });
    }

    window.initRemindersPanel = initRemindersPanel;
})();
