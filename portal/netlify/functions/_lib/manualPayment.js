// Bootcamp payments go to the owner's personal GCash (or cash in person)
// instead of PayMongo, whose commission was too high. Nothing confirms these
// automatically: the student replies with a receipt screenshot and an admin
// clicks Mark as Paid (admin-mark-paid.js).
//
// GCASH_NUMBER / GCASH_NAME env vars override the defaults without a code
// change.

const GCASH = {
    number: process.env.GCASH_NUMBER || '0918-685-1819',
    name: process.env.GCASH_NAME || 'Christopher Lloyd Magno'
};

// Short code the student puts in the GCash message so the payment can be
// matched to their registration. Derived from the id, so nothing to store.
function paymentReference(registrationId) {
    return `CLM-${String(registrationId).replace(/-/g, '').slice(0, 6).toUpperCase()}`;
}

function peso(centavos) {
    return `₱${(centavos / 100).toLocaleString('en-PH', { maximumFractionDigits: 0 })}`;
}

function escapeHtml(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// Instruction box for emails.
function gcashInstructionsHtml({ amountCentavos, reference }) {
    return `
        <div style="margin:16px 0;padding:16px;border:1px solid #ddd;border-radius:8px;background:#f7f7f7;">
            <p style="margin:0;font-weight:bold;">How to pay ${peso(amountCentavos)}</p>
            <p style="margin:12px 0 0 0;"><strong>Option 1 — GCash</strong><br>
            Send to: <strong>${escapeHtml(GCASH.number)}</strong> (${escapeHtml(GCASH.name)})<br>
            Message / note: <strong>${escapeHtml(reference)}</strong></p>
            <p style="margin:12px 0 0 0;"><strong>Option 2 — Cash</strong><br>
            If online payment isn't possible for you, reply to this email and we'll arrange to collect it in person.</p>
            <p style="margin:12px 0 0 0;font-size:13px;color:#555;">After paying via GCash, please <strong>reply to this email with a screenshot of your GCash receipt</strong>
            (showing the reference number) so we can confirm your payment.</p>
        </div>`;
}

module.exports = { GCASH, paymentReference, gcashInstructionsHtml };
