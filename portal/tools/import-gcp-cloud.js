// Imports the GCP Cloud Engineer content from the "project passive" folder into
// the self-paced course (courses.slug = 'gcp-cloud-self-paced').
//
//   node portal/tools/import-gcp-cloud.js "<path to project passive>" [--dry-run] [--show=gcp-s05]
//
// Needs @neondatabase/serverless on NODE_PATH and DATABASE_URL in portal/.env.
// Safe to re-run: modules are matched by modules.source_key and files by
// module_resources.source_key, so a re-run updates them in place, keeps
// quizzes and learner progress, and never touches files uploaded by hand.
//
// Course layout (6 modules = the 6 sessions of "GCP Cloud Engineer 1on1"):
//   The 6 existing modules are merged into the matching sessions. Their title,
//   description, lesson text, quiz and progress are kept; the import adds the
//   session slides, the Cloud Shell lab (.sh) and practice files, and appends a
//   reading built from the session notes (objective, how to study, best
//   practices, common error). The teacher's timeline and answer table are left out.
const fs = require('fs');
const path = require('path');
const { neon } = require('@neondatabase/serverless');

const ROOT = process.argv[2];
const DRY = process.argv.includes('--dry-run');
if (!ROOT || !fs.existsSync(ROOT)) throw new Error('Usage: node import-gcp-cloud.js "<project passive folder>" [--dry-run]');

const COURSE_SLUG = 'gcp-cloud-self-paced';
const MARKER = '<!-- imported: gcp-cloud (sections below are regenerated on re-import) -->';
const MERGE = { 1: 'gcp-s01', 2: 'gcp-s02', 3: 'gcp-s03', 4: 'gcp-s04', 5: 'gcp-s05', 6: 'gcp-s06' };
// Session-specific "how to study" step.
const EXTRA_STEP = {
    1: '**Before anything else:** in the Console, go to Billing → Budgets & alerts and create a small budget (e.g. ₱500) with alerts at 50%, 90% and 100%.',
    2: 'Download **make_sandbox.py** and **daily_report.py** (below) and upload them to Cloud Shell (⋮ → Upload). The lab copies them to your VM.',
    3: 'The lab uploads the sandbox CSVs from Module 2. Run `python3 make_sandbox.py` in Cloud Shell first if the `sandbox/` folder is gone.',
    5: '⚠️ **Cloud SQL is not free.** Download **carinderia_cloudsql.sql** (below), upload it to Cloud Shell, do the lab in one sitting, and run the **CLEANUP** section the same day.',
    6: 'The lab ends with the **final cleanup** of everything you built in this course. Check Billing → Reports the next day.'
};
// Shared practice files: [module, file in _shared, title]
const SHARED_FILES = [
    [2, 'make_sandbox.py', 'Practice files: make_sandbox.py (Ate\'s sales data)'],
    [2, 'daily_report.py', 'daily_report.py: the script that runs on your VM'],
    [5, 'carinderia_cloudsql.sql', 'carinderia_cloudsql.sql: database to import into Cloud SQL']
];

const read = (p) => fs.readFileSync(p, 'utf8');
const b64 = (p) => fs.readFileSync(p).toString('base64');
const two = (n) => String(n).padStart(2, '0');

function sections(md) {
    const out = [];
    let cur = null;
    for (const line of md.split(/\r?\n/)) {
        const m = /^## (.+)$/.exec(line);
        if (m) { cur = { heading: m[1].trim(), body: [] }; out.push(cur); continue; }
        if (cur) cur.body.push(line);
    }
    return out.map((s) => ({ heading: s.heading, body: s.body.join('\n').trim() }));
}

// ---------- build the module definitions ----------
const C_ROOT = path.join(ROOT, 'GCP Cloud Engineer 1on1');
const sessionDirs = fs.readdirSync(C_ROOT).filter((d) => /^Session \d+ - /.test(d)).sort();
if (sessionDirs.length !== 6) throw new Error(`Expected 6 session folders, found ${sessionDirs.length}`);
const defs = [];

sessionDirs.forEach((d, i) => {
    const n = i + 1;
    const key = `gcp-s${two(n)}`;
    const dir = path.join(C_ROOT, d);
    const files = fs.readdirSync(dir);
    const notes = read(path.join(dir, files.find((f) => /_notes\.md$/.test(f))));
    const h1 = (/^# (.+)$/m.exec(notes) || [])[1] || d;
    const title = h1.replace(/^Session \d+\s*[:·]\s*/, '').replace(/\s*\([^)]*\)\s*$/, '').trim();
    // Objective = everything after "**Objective:**" up to the next bold label or heading (may be a bullet list).
    const objective = ((/\*\*Objective:\*\*[ \t]*\n?([\s\S]*?)(?=\n\s*\n\*\*|\n## )/.exec(notes) || [])[1] || '').trim();
    const keep = sections(notes).filter((s) => /best practices|common error/i.test(s.heading));

    const study = [
        `**Open the slides** below (\`Session ${two(n)} slides\`): **→ / Space** next, **N** for the notes.`,
        n === 1
            ? '**Set up:** create a Google account and start the Google Cloud Free Trial at console.cloud.google.com. Nothing to install: every lab runs in **Cloud Shell** (the `>_` button at the top of the Console).'
            : 'Open **Cloud Shell** and set your project again: `gcloud config set project YOUR_PROJECT_ID` (the ID you created in Module 1).',
        EXTRA_STEP[n] || null,
        `**Do the lab:** open \`session${two(n)}_lab.sh\` and copy the commands **one at a time** into Cloud Shell (don't run the whole file). Try each task first: the answers are below the spoiler line, and the cleanup is at the end.`
    ].filter(Boolean).map((s, j) => `${j + 1}. ${s}`);

    const generated = [
        MARKER,
        objective ? `## In this module\n${objective}` : '',
        `## How to study this module\n${study.join('\n')}`,
        ...keep.map((s) => `## ${s.heading}\n${s.body}`)
    ].filter(Boolean).join('\n\n');

    const resources = [];
    const deck = files.find((f) => /\.html$/.test(f));
    if (deck) resources.push({ key: `${key}:slides`, kind: 'slides', title: `Session ${two(n)} slides: ${title}`, file: path.join(dir, deck) });
    for (const [m, f, t] of SHARED_FILES) if (m === n) resources.push({ key: `${key}:${f.replace(/\.\w+$/, '')}`, kind: 'file', title: t, file: path.join(C_ROOT, '_shared', f) });
    const lab = files.find((f) => /_lab\.sh$/.test(f));
    if (lab) resources.push({ key: `${key}:lab`, kind: 'file', title: `Session ${two(n)} lab (Cloud Shell) + answers`, file: path.join(dir, lab) });
    for (const r of resources) if (!fs.existsSync(r.file)) throw new Error(`Missing file: ${r.file}`);

    defs.push({ key, position: n, title, generated, resources });
});

// ---------- apply ----------
const typeFor = (r) => (r.kind === 'slides' ? 'text/html; charset=utf-8' : 'text/plain; charset=utf-8');

(async () => {
    if (DRY) {
        for (const d of defs) {
            console.log(`${d.position}. [${d.key}] ${d.title}`);
            for (const r of d.resources) console.log(`      - ${r.kind.padEnd(6)} ${r.title}  (${Math.round(fs.statSync(r.file).size / 1024)} KB)`);
        }
        const show = process.argv.find((a) => a.startsWith('--show='));
        if (show) console.log(`\n----- reading for ${show.slice(7)} -----\n${defs.find((x) => x.key === show.slice(7)).generated}`);
        console.log('\n(dry run: nothing written)');
        return;
    }
    const envLine = read(path.join(__dirname, '..', '.env')).split(/\r?\n/).find((l) => l.startsWith('DATABASE_URL='));
    const sql = neon(envLine.slice(13).trim().replace(/^["']|["']$/g, ''));
    const [course] = await sql`select id from courses where slug = ${COURSE_SLUG}`;
    if (!course) throw new Error(`Course ${COURSE_SLUG} not found`);

    const existing = await sql`select id, position, source_key from modules where course_id = ${course.id} order by position`;
    for (const m of existing) {
        if (!m.source_key && MERGE[m.position]) await sql`update modules set source_key = ${MERGE[m.position]} where id = ${m.id}`;
    }
    await sql`update modules set position = -1000 - position where course_id = ${course.id}`;

    const keyed = new Map((await sql`select id, source_key, reading_content from modules where course_id = ${course.id} and source_key is not null`).map((m) => [m.source_key, m]));
    for (const d of defs) {
        const prev = keyed.get(d.key);
        const lesson = prev && prev.reading_content ? prev.reading_content.split(MARKER)[0].trim() : '';
        const reading = lesson ? `${lesson}\n\n${d.generated}` : d.generated;
        let id;
        if (prev) {
            id = prev.id;   // keep the existing title, description and free-preview flag
            await sql`update modules set reading_content = ${reading}, position = ${d.position} where id = ${id}`;
        } else {
            [{ id }] = await sql`insert into modules (course_id, position, title, description, reading_content, is_free_preview, source_key)
                                 values (${course.id}, ${d.position}, ${d.title}, ${''}, ${reading}, ${d.position === 1}, ${d.key}) returning id`;
        }
        await sql`delete from module_resources where module_id = ${id} and source_key is not null`;
        let pos = 0;
        for (const r of d.resources) {
            pos += 1;
            await sql`insert into module_resources (module_id, position, kind, title, filename, content_type, data_base64, size_bytes, source_key)
                      values (${id}, ${pos}, ${r.kind}, ${r.title}, ${path.basename(r.file)}, ${typeFor(r)}, ${b64(r.file)}, ${fs.statSync(r.file).size}, ${r.key})`;
        }
        await sql`update module_resources set position = ${pos} + position where module_id = ${id} and source_key is null`;
        console.log(`${d.position}. ${prev ? 'updated' : 'created'}  ${d.title}  (${d.resources.length} files)`);
    }
    const others = await sql`select id from modules where course_id = ${course.id} and position < 0 order by position desc`;
    let next = defs.length;
    for (const m of others) { next += 1; await sql`update modules set position = ${next} where id = ${m.id}`; }
    console.log(`\nDone: ${defs.length} modules${others.length ? `, ${others.length} other module(s) moved after them` : ''}.`);
})().catch((e) => { console.error('FAILED:', e.message); process.exit(1); });
