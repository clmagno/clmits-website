// Admin -> Cohorts -> "Schedule & Breaks" panel (admin-cohort-breaks.js).
// A break = days with no class (holiday, cancelled week, typhoon). Adding one
// slides the remaining classes forward; due dates, content unlocks, the final
// class and the Google Calendar series follow. Students are emailed now, or
// automatically 3 days before the break, plus a "classes resume" reminder.
(function () {
    const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    function day(ymd, withDow = true) {
        if (!ymd) return '—';
        const [y, m, d] = ymd.split('-').map(Number);
        const dow = DOW[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
        return `${withDow ? dow + ', ' : ''}${MON[m - 1]} ${d}${y !== new Date().getFullYear() ? ', ' + y : ''}`;
    }
    const when = (iso) => iso ? new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : null;

    function breakRowHtml(b) {
        const sent = [
            b.announcedAt ? `Announced ${when(b.announcedAt)}` : (b.autoNotify ? 'Announcement goes out automatically 3 days before' : 'No automatic emails'),
            b.resumes ? (b.resumeRemindedAt ? `Resume reminder sent ${when(b.resumeRemindedAt)}` : (b.autoNotify ? `“Classes resume” reminder goes out ${day(addDays(b.resumes.date, -2))}` : '')) : ''
        ].filter(Boolean).join(' · ');
        return `
            <div data-break="${b.id}" class="rounded-lg border ${b.past ? 'border-gray-200 bg-gray-50' : 'border-amber-300 bg-amber-50'} p-3">
                <div class="flex flex-wrap items-start justify-between gap-2">
                    <div>
                        <p class="text-sm font-black">${esc(b.reason)} <span class="font-bold text-gray-500">· no class ${b.skipped.map((d) => day(d)).join(', ')}</span></p>
                        <p class="text-xs text-gray-600">${b.resumes ? `Classes resume <b>${day(b.resumes.date)}</b> (Week ${b.resumes.week})` : 'No classes after this break'}</p>
                        ${b.message ? `<p class="mt-1 whitespace-pre-line text-xs text-gray-700">💡 ${esc(b.message)}</p>` : ''}
                        <p class="mt-1 text-[11px] text-gray-500">${esc(sent)}</p>
                    </div>
                    <div class="flex flex-wrap gap-2">
                        <button type="button" data-b-preview="announce" class="rounded-lg border border-line bg-white px-2.5 py-1 text-[11px] font-black hover:bg-paper">Preview email</button>
                        <button type="button" data-b-send="announce" class="rounded-lg bg-ink px-2.5 py-1 text-[11px] font-black text-white hover:brightness-110">${b.announcedAt ? 'Email again' : 'Email students now'}</button>
                        ${b.resumes ? `<button type="button" data-b-send="resume" class="rounded-lg border border-line bg-white px-2.5 py-1 text-[11px] font-black hover:bg-paper">Send “classes resume”</button>` : ''}
                        <button type="button" data-b-edit class="rounded-lg border border-line bg-white px-2.5 py-1 text-[11px] font-black hover:bg-paper">Edit</button>
                        <button type="button" data-b-remove class="rounded-lg border border-red-200 bg-white px-2.5 py-1 text-[11px] font-black text-red-600 hover:bg-red-50">Remove</button>
                    </div>
                </div>
                <div data-b-editform class="mt-3 hidden space-y-2">
                    <input data-b-reason value="${esc(b.reason)}" maxlength="120" class="w-full rounded-lg border border-gray-300 px-2 py-1.5 text-xs">
                    <textarea data-b-message rows="3" maxlength="3000" class="w-full rounded-lg border border-gray-300 px-2 py-1.5 text-xs" placeholder="Advice for students during the break">${esc(b.message || '')}</textarea>
                    <label class="flex items-center gap-2 text-xs font-bold"><input type="checkbox" data-b-auto ${b.autoNotify ? 'checked' : ''}> Send the automatic emails</label>
                    <button type="button" data-b-save class="rounded-lg bg-ink px-3 py-1.5 text-xs font-black text-white">Save</button>
                </div>
                <p data-b-result class="mt-2 text-xs font-bold"></p>
                <div data-b-previewbox class="mt-2 hidden rounded-lg border border-line bg-white p-3 text-xs"></div>
            </div>`;
    }

    function addDays(ymd, n) {
        const [y, m, d] = ymd.split('-').map(Number);
        return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
    }

    function scheduleTableHtml(o) {
        const byWeek = new Map();
        for (const c of o.classes) {
            if (!byWeek.has(c.week)) byWeek.set(c.week, []);
            byWeek.get(c.week).push(c);
        }
        const due = new Map(o.activities.map((a) => [a.week, a]));
        const rows = [...byWeek.entries()].map(([w, cs]) => {
            const held = cs.every((c) => c.held);
            const a = due.get(w);
            return `<tr class="${held ? 'text-gray-400' : ''}">
                <td class="py-1 pr-3 font-black">Week ${w}</td>
                <td class="py-1 pr-3">${cs.map((c) => `${day(c.date)}${c.holiday ? ` <span class="font-black text-amber-700" title="${esc(c.holiday)}">⚠ ${esc(c.holiday)}</span>` : ''}`).join(', ')}${held ? ' ✓' : ''}</td>
                <td class="py-1">${a ? `${esc(a.title.replace(/^Week \d+ (Project|Capstone): /, ''))} — due <b>${day(a.dueDate)}</b>` : ''}</td>
            </tr>`;
        }).join('');
        return `<table class="w-full text-left text-xs"><tbody>${rows}</tbody></table>`;
    }

    function panelHtml(o) {
        const warnings = o.holidayWarnings.map((h) => `
            <div class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs">
                <span>⚠ <b>${day(h.date)}</b> (Week ${h.week}) is <b>${esc(h.holiday)}</b>. Holding class?</span>
                <button type="button" data-holiday="${h.date}" data-holiday-name="${esc(h.holiday)}" class="rounded-lg border border-line bg-white px-2.5 py-1 font-black hover:bg-paper">Mark as no class…</button>
            </div>`).join('');
        return `
            <div class="rounded-lg border border-line bg-paper p-4">
                <div class="flex flex-wrap items-baseline justify-between gap-2">
                    <p class="text-xs font-black uppercase tracking-wide text-gray-500">Schedule &amp; breaks</p>
                    <p class="text-xs text-gray-600">Final class: <b>${day(o.finalClass)}</b>${o.skipped.length ? ` · ${o.skipped.length} day(s) skipped` : ''}${o.cohort.hasCalendar ? ' · Calendar invite follows these dates' : ''}</p>
                </div>
                ${o.cohort.accessSyncError ? `<p class="mt-2 text-xs font-bold text-red-600">Google sync: ${esc(o.cohort.accessSyncError)}</p>` : ''}
                <div class="mt-3 space-y-2">${warnings}</div>
                <div class="mt-3 space-y-2">${o.breaks.length ? o.breaks.map(breakRowHtml).join('') : '<p class="text-xs text-gray-500">No breaks. Every class runs on its regular day.</p>'}</div>

                <details data-addbreak class="mt-4 rounded-lg border border-line bg-white p-3" ${o.breaks.length ? '' : 'open'}>
                    <summary class="cursor-pointer text-sm font-black">+ Add a break (no class)</summary>
                    <p class="mt-2 text-[11px] text-gray-600">Holiday, cancelled class, typhoon… The remaining classes move to the next class days; due dates, content unlocks, the final class and the calendar invite follow automatically.</p>
                    <div class="mt-3 grid gap-2 sm:grid-cols-3">
                        <label class="text-[11px] font-bold">First day with no class<input type="date" data-nb-start class="mt-1 w-full rounded-lg border border-gray-300 px-2 py-1.5 text-xs"></label>
                        <label class="text-[11px] font-bold">Last day with no class<input type="date" data-nb-end class="mt-1 w-full rounded-lg border border-gray-300 px-2 py-1.5 text-xs"></label>
                        <label class="text-[11px] font-bold">Reason (students see this)<input data-nb-reason maxlength="120" placeholder="Holiday break" class="mt-1 w-full rounded-lg border border-gray-300 px-2 py-1.5 text-xs"></label>
                    </div>
                    <label class="mt-2 block text-[11px] font-bold">Advice for students (optional, goes in the email and on their dashboard)
                        <textarea data-nb-message rows="3" maxlength="3000" placeholder="e.g. Use the break to rewatch the recordings and finish your project. Bring questions on the first class back." class="mt-1 w-full rounded-lg border border-gray-300 px-2 py-1.5 text-xs"></textarea></label>
                    <div class="mt-2 flex flex-wrap gap-4 text-xs font-bold">
                        <label class="flex items-center gap-1.5"><input type="radio" name="nb-notify-${o.cohort.id}" value="now" checked> Email students now</label>
                        <label class="flex items-center gap-1.5"><input type="radio" name="nb-notify-${o.cohort.id}" value="auto"> Email automatically 3 days before</label>
                        <label class="flex items-center gap-1.5"><input type="radio" name="nb-notify-${o.cohort.id}" value="off"> Don't email</label>
                    </div>
                    <div data-nb-impact class="mt-3 hidden rounded-lg border border-violet-200 bg-violet-50 p-3 text-xs"></div>
                    <div class="mt-3 flex flex-wrap items-center gap-2">
                        <button type="button" data-nb-preview class="rounded-lg border border-line px-3 py-1.5 text-xs font-black hover:bg-paper">Preview changes</button>
                        <button type="button" data-nb-add class="rounded-lg bg-ink px-3 py-1.5 text-xs font-black text-white hover:brightness-110 disabled:opacity-60">Add break</button>
                        <p data-nb-result class="text-xs font-bold"></p>
                    </div>
                </details>

                <details data-catchup class="mt-4 rounded-lg border border-line bg-white p-3" ${o.catchup ? 'open' : ''}>
                    <summary class="cursor-pointer text-sm font-black">Catch-up deadline ${o.catchup ? `<span class="font-bold text-emerald-700">· Weeks 1–${o.catchup.throughWeek} due ${day(o.catchup.dueOn)}</span>` : '<span class="font-bold text-gray-400">· none</span>'}</summary>
                    <p class="mt-2 text-[11px] text-gray-600">One later deadline for every project up to a week, e.g. a batch that joined the portal mid-way or after missed classes. Projects already due later than this keep their own date.</p>
                    <div class="mt-3 flex flex-wrap items-end gap-2">
                        <label class="text-[11px] font-bold">Projects up to<select data-cu-week class="mt-1 block rounded-lg border border-gray-300 px-2 py-1.5 text-xs">${Array.from({ length: o.cohort.durationWeeks }, (_, i) => i + 1).map((w) => `<option value="${w}" ${o.catchup && o.catchup.throughWeek === w ? 'selected' : ''}>Week ${w}</option>`).join('')}</select></label>
                        <label class="text-[11px] font-bold">are due on<input type="date" data-cu-date value="${o.catchup ? o.catchup.dueOn : ''}" class="mt-1 block rounded-lg border border-gray-300 px-2 py-1.5 text-xs"></label>
                        <button type="button" data-cu-save class="rounded-lg bg-ink px-3 py-1.5 text-xs font-black text-white hover:brightness-110">Save</button>
                        ${o.catchup ? '<button type="button" data-cu-clear class="rounded-lg border border-line px-3 py-1.5 text-xs font-black hover:bg-paper">Remove</button>' : ''}
                        <p data-cu-result class="text-xs font-bold"></p>
                    </div>
                    <p class="mt-2 text-[11px] text-gray-500">Students aren't emailed; their dashboard shows the new due dates right away.</p>
                </details>

                <details class="mt-4">
                    <summary class="cursor-pointer text-xs font-black text-gray-600">Class-by-class schedule &amp; due dates</summary>
                    <div class="mt-2 overflow-x-auto">${scheduleTableHtml(o)}</div>
                </details>
            </div>`;
    }

    function impactHtml(i) {
        const changes = i.dueChanges.slice(0, 4).map((a) => `<li>${esc(a.title)}: ${day(a.before)} → <b>${day(a.after)}</b></li>`).join('');
        return `<p><b>No class:</b> ${i.skipped.map((d) => day(d)).join(', ')}${i.pastDays ? ` <span class="text-amber-700">(${i.pastDays} already passed: fine for recording what happened)</span>` : ''}</p>
            <p><b>Classes resume:</b> ${i.resumes ? `${day(i.resumes.date)} (Week ${i.resumes.week})` : '—'}</p>
            <p><b>Final class:</b> ${day(i.finalClass.before)} → <b>${day(i.finalClass.after)}</b></p>
            ${i.dueChanges.length ? `<p class="mt-1"><b>${i.dueChanges.length} due date(s) move</b>, e.g.:</p><ul class="list-disc pl-5">${changes}</ul>` : ''}`;
    }

    function resultText(list) {
        if (!list) return '';
        const failed = list.filter((r) => !r.sent);
        const sent = list.length - failed.length;
        return failed.length ? `${sent} emailed, ${failed.length} failed: ${failed.map((r) => `${r.email || ''} ${r.error || ''}`).join('; ')}` : `Emailed all ${sent} ✓`;
    }

    async function initBreaksPanel(slot, cohortId) {
        slot.dataset.loaded = '1';
        slot.innerHTML = '<p class="text-sm text-gray-500">Loading schedule…</p>';
        const { ok, data } = await apiFetch(`admin-cohort-breaks?cohortId=${encodeURIComponent(cohortId)}`);
        if (!ok) { slot.innerHTML = `<p class="text-sm text-red-600">${esc((data && data.error) || 'Could not load the schedule.')}</p>`; return; }
        render(slot, cohortId, data);
    }

    function render(slot, cohortId, o, flash) {
        slot.innerHTML = panelHtml(o);
        if (flash) {
            const p = document.createElement('p');
            p.className = `mt-2 text-xs font-bold ${flash.bad ? 'text-amber-700' : 'text-emerald-700'}`;
            p.textContent = flash.text;
            slot.firstElementChild.prepend(p);
        }
        const post = (body) => apiFetch('admin-cohort-breaks', { method: 'POST', body: JSON.stringify(body) });
        const form = slot.querySelector('[data-addbreak]');
        const v = (sel) => form.querySelector(sel).value;
        const notifyChoice = () => (form.querySelector(`input[name="nb-notify-${cohortId}"]:checked`) || {}).value || 'auto';
        const nbResult = form.querySelector('[data-nb-result]');
        const impactBox = form.querySelector('[data-nb-impact]');
        const body = () => ({ cohortId, startsOn: v('[data-nb-start]'), endsOn: v('[data-nb-end]') || v('[data-nb-start]'), reason: v('[data-nb-reason]'), message: v('[data-nb-message]'), notify: notifyChoice() });

        form.querySelector('[data-nb-preview]').addEventListener('click', async () => {
            nbResult.textContent = '';
            const { ok, data } = await post({ ...body(), action: 'preview' });
            if (!ok) { nbResult.textContent = data.error; nbResult.className = 'text-xs font-bold text-red-600'; impactBox.classList.add('hidden'); return; }
            impactBox.innerHTML = impactHtml(data.impact);
            impactBox.classList.remove('hidden');
        });
        form.querySelector('[data-nb-add]').addEventListener('click', async (e) => {
            const b = body();
            const say = { now: 'and email every active student now', auto: 'and email students automatically 3 days before it starts', off: 'without emailing students' }[b.notify];
            if (!confirm(`Add this break ${say}? The calendar invite updates right away.`)) return;
            e.currentTarget.disabled = true;
            nbResult.textContent = 'Saving…'; nbResult.className = 'text-xs font-bold text-gray-500';
            const { ok, data } = await post({ ...b, action: 'add' });
            if (!ok) { e.currentTarget.disabled = false; nbResult.textContent = data.error; nbResult.className = 'text-xs font-bold text-red-600'; return; }
            const cal = data.calendar && (data.calendar.error ? ` Calendar: ${data.calendar.error}` : data.calendar.schedule && data.calendar.schedule.changed ? ' Calendar invite updated.' : '');
            render(slot, cohortId, data, { text: `Break added.${cal || ''} ${resultText(data.emailed)}`.trim(), bad: Boolean(data.emailed && data.emailed.some((r) => !r.sent)) });
        });

        const cu = slot.querySelector('[data-catchup]');
        const cuSave = async (payload) => {
            const out = cu.querySelector('[data-cu-result]');
            const { ok, data } = await post({ action: 'catchup', cohortId, ...payload });
            if (!ok) { out.textContent = data.error; out.className = 'text-xs font-bold text-red-600'; return; }
            render(slot, cohortId, data, { text: payload.dueOn ? 'Catch-up deadline saved ✓' : 'Catch-up deadline removed.' });
        };
        cu.querySelector('[data-cu-save]').addEventListener('click', () => cuSave({ dueOn: cu.querySelector('[data-cu-date]').value, throughWeek: Number(cu.querySelector('[data-cu-week]').value) }));
        const cuClear = cu.querySelector('[data-cu-clear]');
        if (cuClear) cuClear.addEventListener('click', () => cuSave({ dueOn: null }));

        slot.querySelectorAll('[data-holiday]').forEach((btn) => btn.addEventListener('click', () => {
            form.open = true;
            form.querySelector('[data-nb-start]').value = btn.dataset.holiday;
            form.querySelector('[data-nb-end]').value = btn.dataset.holiday;
            form.querySelector('[data-nb-reason]').value = btn.dataset.holidayName;
            form.querySelector('[data-nb-preview]').click();
            form.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }));

        slot.querySelectorAll('[data-break]').forEach((row) => {
            const id = row.dataset.break;
            const res = row.querySelector('[data-b-result]');
            const box = row.querySelector('[data-b-previewbox]');
            row.querySelector('[data-b-preview]').addEventListener('click', async () => {
                const { ok, data } = await post({ action: 'email', id, kind: 'announce', dryRun: true });
                if (!ok) { res.textContent = data.error; res.className = 'mt-2 text-xs font-bold text-red-600'; return; }
                const first = data.preview[0];
                box.innerHTML = first ? `<p class="font-black">${esc(first.subject)}</p><p class="text-gray-500">To ${data.count} student(s). Sample for ${esc(first.email)}:</p><div class="mt-2 border-t border-line pt-2">${first.html}</div>` : 'No active students to email.';
                box.classList.toggle('hidden');
            });
            row.querySelectorAll('[data-b-send]').forEach((btn) => btn.addEventListener('click', async () => {
                const kind = btn.dataset.bSend;
                if (!confirm(kind === 'resume' ? 'Email every active student that classes resume?' : 'Email every active student about this break now?')) return;
                btn.disabled = true; res.textContent = 'Sending…'; res.className = 'mt-2 text-xs font-bold text-gray-500';
                const { ok, data } = await post({ action: 'email', id, kind });
                if (!ok) { btn.disabled = false; res.textContent = data.error; res.className = 'mt-2 text-xs font-bold text-red-600'; return; }
                render(slot, cohortId, data, { text: resultText(data.emailed), bad: data.emailed.some((r) => !r.sent) });
            }));
            row.querySelector('[data-b-edit]').addEventListener('click', () => row.querySelector('[data-b-editform]').classList.toggle('hidden'));
            row.querySelector('[data-b-save]').addEventListener('click', async () => {
                const { ok, data } = await post({ action: 'update', id, reason: row.querySelector('[data-b-reason]').value, message: row.querySelector('[data-b-message]').value, autoNotify: row.querySelector('[data-b-auto]').checked });
                if (!ok) { res.textContent = data.error; res.className = 'mt-2 text-xs font-bold text-red-600'; return; }
                render(slot, cohortId, data, { text: 'Saved ✓' });
            });
            row.querySelector('[data-b-remove]').addEventListener('click', async () => {
                if (!confirm('Remove this break? Classes go back to their regular days, and due dates and the calendar invite follow. Students are NOT emailed. Use “Email Schedule Update” if they need to know.')) return;
                const { ok, data } = await post({ action: 'remove', id });
                if (!ok) { res.textContent = data.error; res.className = 'mt-2 text-xs font-bold text-red-600'; return; }
                render(slot, cohortId, data, { text: 'Break removed.' });
            });
        });
    }

    window.initBreaksPanel = initBreaksPanel;
})();
