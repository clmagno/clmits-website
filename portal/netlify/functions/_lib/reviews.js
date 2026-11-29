// Shared bits for student reviews (migration 022).

const PROGRAMS = [
    'Cloud + Data Engineering Track',
    'GCP Associate Cloud Engineer Bootcamp',
    'Python Automation for IT & Ops',
    'SQL Foundations',
    'Self-Paced Course',
    'Corporate / Company Training',
    'Other Training'
];

const MAX_PHOTOS = 3;
const MAX_PHOTO_BYTES = 1.5 * 1024 * 1024;
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

// data:image/jpeg;base64,... -> { contentType, base64 } or { error }
function parsePhoto(dataUrl) {
    const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
    if (!m || !PHOTO_TYPES.includes(m[1])) return { error: 'Photos must be JPG, PNG, or WebP images.' };
    const bytes = Math.floor((m[2].length * 3) / 4);
    if (bytes > MAX_PHOTO_BYTES) return { error: 'One of the photos is too large.' };
    return { contentType: m[1], base64: m[2] };
}

function photoUrl(id) {
    const base = process.env.PORTAL_URL || 'https://portal.clmits.com';
    return `${base}/.netlify/functions/review-photo?id=${id}`;
}

module.exports = { PROGRAMS, MAX_PHOTOS, parsePhoto, photoUrl };
