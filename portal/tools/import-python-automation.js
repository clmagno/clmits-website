// Imports the Python Automation content from the "project passive" folder into
// the self-paced course (courses.slug = 'python-automation-self-paced').
//
//   node portal/tools/import-python-automation.js "<path to project passive>" [--dry-run] [--show=py-s03]
//
// Needs @neondatabase/serverless on NODE_PATH and DATABASE_URL in portal/.env.
// Safe to re-run: modules are matched by modules.source_key and files by
// module_resources.source_key, so a re-run updates them in place, keeps
// quizzes and learner progress, and never touches files uploaded by hand.
//
// Course layout (6 modules = the 6 sessions of "Python Automation 1on1"):
//   The 6 existing modules are merged into the matching sessions. Their title,
//   description, lesson text, quiz and progress are kept; the import adds the
//   session slides, exercises (.py) and helper scripts, and appends a reading
//   built from the session notes (objective, how to study, best practices,
//   common error). The teacher's timeline and answer table are left out.
const fs = require('fs');
const path = require('path');
const { neon } = require('@neondatabase/serverless');

const ROOT = process.argv[2];
const DRY = process.argv.includes('--dry-run');
if (!ROOT || !fs.existsSync(ROOT)) throw new Error('Usage: node import-python-automation.js "<project passive folder>" [--dry-run]');

const COURSE_SLUG = 'python-automation-self-paced';
const MARKER = '<!-- imported: python-automation (sections below are regenerated on re-import) -->';
const MERGE = { 1: 'py-s01', 2: 'py-s02', 3: 'py-s03', 4: 'py-s04', 5: 'py-s05', 6: 'py-s06' };
// Session-specific "how to study" step (after slides + sandbox, before exercises).
const EXTRA_STEP = {
    3: 'Install the library once: `pip install requests`. The exercises call free public APIs (JSONPlaceholder, Open-Meteo), so you need internet.',
    4: 'Install the library once: `pip install schedule`. Download **daily_report.py** (below) into the folder that has `sandbox/`: the slides and exercises use it.',
    5: 'The exercises use `sandbox/broken_orders.csv`. Re-run `make_sandbox.py` first for a fresh copy. Exercise 5 needs internet.',
    6: 'Download **ate_report.py** (below) into the folder that has `sandbox/`. It is the full capstone script. Everything runs as a **dry run** (saves a `.eml` file) until you add `--send`.'
};
// Helper scripts shipped with a session: [module, file in session folder, title]
const HELPERS = [
    [4, 'daily_report.py', 'daily_report.py: the schedulable report script'],
    [6, 'ate_report.py', 'ate_report.py: the capstone script (email report)']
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
const P_ROOT = path.join(ROOT, 'Python Automation 1on1');
const sessionDirs = fs.readdirSync(P_ROOT).filter((d) => /^Session \d+ - /.test(d)).sort();
if (sessionDirs.length !== 6) throw new Error(`Expected 6 session folders, found ${sessionDirs.length}`);
const defs = [];

sessionDirs.forEach((d, i) => {
    const n = i + 1;
    const key = `py-s${two(n)}`;
    const dir = path.join(P_ROOT, d);
    const files = fs.readdirSync(dir);
    const notes = read(path.join(dir, files.find((f) => /_notes\.md$/.test(f))));
    const h1 = (/^# (.+)$/m.exec(notes) || [])[1] || d;
    const title = h1.replace(/^Session \d+\s*[:·]\s*/, '').replace(/\s*\([^)]*\)\s*$/, '').trim();
    const objective = ((/\*\*Objective:\*\*\s*(.+)/.exec(notes) || [])[1] || '').trim();
    const keep = sections(notes).filter((s) => /best practices|common error/i.test(s.heading));

    const study = [
        `**Open the slides** below (\`Session ${two(n)} slides\`): **→ / Space** next, **N** for the notes.`,
        n === 1
            ? '**Set up:** install **Python 3.10+** (python.org, tick *Add python.exe to PATH*) and **VS Code** with the Python extension. Download **make_sandbox.py** (below) into an empty folder and run `python make_sandbox.py`. It creates the `sandbox/` practice files every module uses; re-running it resets them.'
            : 'Make sure you have the `sandbox/` folder (run **make_sandbox.py** from Module 1; re-run it anytime to reset the files).',
        EXTRA_STEP[n] || null,
        `**Do the exercises:** download \`session${two(n)}_exercises.py\` into the same folder as \`sandbox/\` and run it with \`python\`. Try each one first: the answers are below the spoiler line.`
    ].filter(Boolean).map((s, j) => `${j + 1}. ${s}`);

    const generated = [
        MARKER,
        objective ? `## In this module\n${objective}` : '',
        `## How to study this module\n${study.join('\n')}`,
        ...keep.map((s) => `## ${s.heading.replace(/ covered$/i, '')}\n${s.body}`)
    ].filter(Boolean).join('\n\n');

    const resources = [];
    if (n === 1) resources.push({ key: `${key}:sandbox`, kind: 'file', title: 'Practice files: make_sandbox.py (run this first)', file: path.join(P_ROOT, '_shared', 'make_sandbox.py') });
    const deck = files.find((f) => /\.html$/.test(f));
    if (deck) resources.push({ key: `${key}:slides`, kind: 'slides', title: `Session ${two(n)} slides: ${title}`, file: path.join(dir, deck) });
    for (const [m, f, t] of HELPERS) if (m === n) resources.push({ key: `${key}:${f.replace(/\.py$/, '')}`, kind: 'file', title: t, file: path.join(dir, f) });
    const ex = files.find((f) => /_exercises\.py$/.test(f));
    if (ex) resources.push({ key: `${key}:exercises`, kind: 'file', title: `Session ${two(n)} exercises + answers`, file: path.join(dir, ex) });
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

    // First import: tag the existing modules with the session they merge into.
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
