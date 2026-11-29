// Admin override of one registration's payment terms -- for special
// discounts agreed per person, which the public price list
// (bootcampPricing.js) can't express. Used by admin-register-attendee.js
// (when adding a registrant to a cohort) and admin-registration-plan.js
// (adjusting terms on their own).
//
// The admin supplies:
//   downPaymentCentavos -- the first payment (what they paid / will pay up front)
//   dpReceived          -- true marks the first payment paid (e.g. cash/GCash
//                          received outside PayMongo); false leaves it as-is
//   balanceCentavos     -- what's still owed after the down payment and any
//                          installments already paid
//   installmentCount    -- how many monthly payments the balance is split into
//                          (0 only when the balance is 0)
//   monthlyCentavos     -- each monthly payment; the LAST one absorbs any
//                          difference so the installments always sum to the
//                          balance exactly
//   firstDueDate        -- optional 'YYYY-MM-DD'; installment i is due i-1
//                          months later (same day, clamped to month end) and
//                          its label says "(on or before Mon D, YYYY)" -- the
//                          admin message draft reads the date from there
//   note                -- optional reason, e.g. "Referral discount -₱2,000"
//
// Paid installments are never touched. Unpaid ones (scheduled, or pending
// with a link already sent) are replaced by the new schedule.

const MAX_INSTALLMENTS = 12;

function toCentavos(value) {
    const n = Number(value);
    return Number.isFinite(n) ? Math.round(n) : NaN;
}

// Returns { error } or { plan } with every amount as integer centavos and
// the full list of new installment amounts.
function parsePlan(input) {
    if (!input || typeof input !== 'object') return { error: 'Missing payment terms.' };

    const downPaymentCentavos = toCentavos(input.downPaymentCentavos);
    const balanceCentavos = toCentavos(input.balanceCentavos);
    const installmentCount = Number(input.installmentCount);
    const monthlyCentavos = toCentavos(input.monthlyCentavos);
    const note = input.note ? String(input.note).trim().slice(0, 300) : null;
    const firstDueDate = input.firstDueDate ? String(input.firstDueDate).trim() : null;
    if (firstDueDate && !isValidYmd(firstDueDate)) return { error: 'First due date isn’t a valid date.' };

    if (!(downPaymentCentavos > 0)) return { error: 'Down payment must be more than ₱0.' };
    if (!(balanceCentavos >= 0)) return { error: 'Remaining balance can’t be negative.' };
    if (!Number.isInteger(installmentCount) || installmentCount < 0 || installmentCount > MAX_INSTALLMENTS) {
        return { error: `Number of installments must be 0–${MAX_INSTALLMENTS}.` };
    }

    const amounts = [];
    if (balanceCentavos === 0) {
        if (installmentCount !== 0) return { error: 'No remaining balance — set installments to 0.' };
    } else {
        if (installmentCount === 0) return { error: 'There’s a remaining balance — set at least 1 installment.' };
        if (!(monthlyCentavos > 0)) return { error: 'Monthly payment must be more than ₱0.' };
        const last = balanceCentavos - monthlyCentavos * (installmentCount - 1);
        if (last <= 0) {
            return { error: 'Monthly payment × installments is more than the remaining balance — lower the monthly amount.' };
        }
        for (let i = 1; i < installmentCount; i++) amounts.push(monthlyCentavos);
        amounts.push(last);
    }

    return {
        plan: {
            downPaymentCentavos,
            dpReceived: Boolean(input.dpReceived),
            balanceCentavos,
            installmentCount,
            monthlyCentavos,
            amounts,
            labels: amounts.map((_, i) => installmentLabel(i + 1, amounts.length, firstDueDate)),
            note
        }
    };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function isValidYmd(ymd) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
    if (!m) return false;
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    return mo >= 1 && mo <= 12 && d >= 1 && d <= new Date(Date.UTC(y, mo, 0)).getUTCDate();
}

// 'YYYY-MM-DD' + n months -> 'Mon D, YYYY'. Jan 31 + 1 month = Feb 28/29,
// not Mar 3. Pure calendar math in UTC, no timezone involved.
function dueDateText(firstYmd, monthsLater) {
    const [y, mo, d] = firstYmd.split('-').map(Number);
    const target = new Date(Date.UTC(y, mo - 1 + monthsLater, 1));
    const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
    return `${MONTHS[target.getUTCMonth()]} ${Math.min(d, lastDay)}, ${target.getUTCFullYear()}`;
}

function installmentLabel(index, count, firstDueDate) {
    const base = count === 1 ? 'Balance' : `Monthly Installment ${index}`;
    return firstDueDate ? `${base} (on or before ${dueDateText(firstDueDate, index - 1)})` : base;
}

// Applies an already-parsed plan. Returns { error, statusCode } or
// { registration } (the updated row, with its installments).
async function applyPlan(sql, registrationId, plan) {
    const [reg] = await sql`
        select id, status from bootcamp_registrations where id = ${registrationId}
    `;
    if (!reg) return { error: 'Registration not found.', statusCode: 404 };

    const existing = await sql`
        select position, amount_centavos, status from bootcamp_installments
        where registration_id = ${registrationId}
    `;
    const paidInstallmentsCentavos = existing
        .filter((i) => i.status === 'paid')
        .reduce((sum, i) => sum + i.amount_centavos, 0);
    // Start numbering after every existing row (not just paid ones), so a
    // new position can never collide with a row the delete below keeps.
    const nextPosition = existing.reduce((max, i) => Math.max(max, i.position), 1) + 1;

    const totalCentavos = plan.downPaymentCentavos + paidInstallmentsCentavos + plan.balanceCentavos;

    // One transaction: never leave a registration with its old unpaid rows
    // deleted but the new schedule missing.
    const queries = [
        sql`
            update bootcamp_registrations
            set amount_centavos = ${plan.downPaymentCentavos},
                total_price_centavos = ${totalCentavos},
                status = case when ${plan.dpReceived}::boolean then 'paid' else status end,
                paid_at = case when ${plan.dpReceived}::boolean then coalesce(paid_at, now()) else paid_at end,
                plan_note = ${plan.note},
                plan_overridden_at = now()
            where id = ${registrationId}
        `,
        sql`
            delete from bootcamp_installments
            where registration_id = ${registrationId} and status <> 'paid'
        `,
        ...plan.amounts.map((amount, i) => sql`
            insert into bootcamp_installments (registration_id, position, label, amount_centavos, status)
            values (${registrationId}, ${nextPosition + i}, ${plan.labels[i]}, ${amount}, 'scheduled')
        `)
    ];
    await sql.transaction(queries);

    const [updated] = await sql`
        select id, full_name, email, phone, offering_slug, tier, tier_label,
               amount_centavos, total_price_centavos, currency, status, created_at, paid_at,
               reminder_count, last_reminded_at, plan_note, plan_overridden_at, payment_method, payment_reference
        from bootcamp_registrations where id = ${registrationId}
    `;
    const installments = await sql`
        select id, registration_id, position, label, amount_centavos, status, paid_at, payment_method, payment_reference
        from bootcamp_installments
        where registration_id = ${registrationId}
        order by position
    `;
    return { registration: { ...updated, installments } };
}

module.exports = { parsePlan, applyPlan, dueDateText, MAX_INSTALLMENTS };
