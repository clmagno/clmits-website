// Imports the Data Engineering Bootcamp content (decks, phase books, exercises,
// project reference code, setup data) into course_week_files for the bootcamp
// course, so every cohort of that course sees it in Class Materials, view-only,
// unlocking week by week after each class (_lib/courseFiles.js).
//
//   node portal/tools/import-de-bootcamp.js "<...\Data Engineering Bootcamp\V2\New folder>" [--dry-run]
//
// Needs @neondatabase/serverless on NODE_PATH and DATABASE_URL in portal/.env.
// Re-runnable: rows are matched on source_key and updated in place; files no
// longer in the folder are removed. Never uploaded: weekNN_notes.md (teacher
// notes), _src/ (deck source + presenter build), README.md, .git, the deck
// build/verify tooling in _shared.
//
// Unlock rules (release_week = the class after which it becomes visible):
//   slides + exercises ......... their own week
//   project reference code ..... the NEXT week (after the project is due); README_TEMPLATE: own week
//   setup data (schema, seed, make_data.py) ... week 1
//   Phase books ................ first week of the phase (1, 5, 9)
const fs = require('fs');
const path = require('path');
const { neon } = require('@neondatabase/serverless');

const ROOT = process.argv[2];
const DRY = process.argv.includes('--dry-run');
const COURSE_SLUG = process.argv.find((a) => a.startsWith('--course='))?.slice(9) || 'cloud-de-bundle';
if (!ROOT || !fs.existsSync(ROOT)) throw new Error('Usage: node import-de-bootcamp.js "<bootcamp content folder>" [--dry-run] [--course=slug]');

const DECKS = path.join(ROOT, 'Bootcamp Decks');
const LAST_WEEK = 12;
const two = (n) => String(n).padStart(2, '0');
const typeOf = (f) => (/\.html?$/i.test(f) ? 'text/html; charset=utf-8' : 'text/plain; charset=utf-8');

const defs = [];
let pos = 0;
const add = (d) => defs.push({ position: (pos += 1), ...d, content_type: typeOf(d.file), filename: path.basename(d.file) });

// Phase books (general resources)
const PHASES = [[1, 1, 'Foundations'], [2, 5, 'Data Processing'], [3, 9, 'Big Data and Automation']];
for (const [n, rel, name] of PHASES) {
    const file = path.join(ROOT, `Phase_${n}_Book.html`);
    if (fs.existsSync(file)) add({ key: `book-${n}`, kind: 'book', week: null, release_week: rel, title: `Phase ${n} Book: ${name} (Weeks ${rel}–${rel + 3})`, file });
}
// Setup data (general resources)
for (const [f, title] of [['01_schema.sql', 'BrightCart database: 01_schema.sql'], ['02_seed_clean_data.sql', 'BrightCart data: 02_seed_clean_data.sql'], ['make_data.py', 'make_data.py (creates the CSV/JSON files from the seed)']]) {
    const file = path.join(DECKS, '_shared', f);
    if (fs.existsSync(file)) add({ key: `data-${f}`, kind: 'data', week: null, release_week: 1, title, file });
}
// Weeks
for (const phase of fs.readdirSync(DECKS).filter((d) => /^Phase \d/.test(d)).sort()) {
    for (const wk of fs.readdirSync(path.join(DECKS, phase)).filter((d) => /^Week \d+ - /.test(d)).sort()) {
        const week = Number(/^Week (\d+)/.exec(wk)[1]);
        const name = wk.replace(/^Week \d+ - /, '');
        const dir = path.join(DECKS, phase, wk);
        const files = fs.readdirSync(dir).filter((f) => fs.statSync(path.join(dir, f)).isFile());
        for (const f of files.sort()) {
            const file = path.join(dir, f);
            if (/_notes\.md$/i.test(f)) continue;                      // teacher notes: never
            if (/\.html$/i.test(f)) {
                add({ key: `w${two(week)}-slides`, kind: 'slides', week, release_week: week, title: `Week ${two(week)}: ${name}`, file });
            } else if (/^week\d+_exercises\./i.test(f)) {
                add({ key: `w${two(week)}-exercises`, kind: 'exercises', week, release_week: week, title: `Week ${two(week)} exercises (answers at the bottom)`, file });
            } else if (/^README_TEMPLATE/i.test(f)) {
                add({ key: `w${two(week)}-${f}`, kind: 'code', week, release_week: week, title: `${f} (template for your capstone README)`, file });
            } else {
                add({ key: `w${two(week)}-${f}`, kind: 'code', week, release_week: Math.min(week + 1, LAST_WEEK), title: f, file });
            }
        }
    }
}

(async () => {
    const byWeek = new Map();
    for (const d of defs) {
        const k = d.week == null ? 'general' : `week ${two(d.week)}`;
        if (!byWeek.has(k)) byWeek.set(k, []);
        byWeek.get(k).push(d);
    }
    for (const [k, list] of byWeek) {
        console.log(k);
        for (const d of list) console.log(`   ${d.kind.padEnd(9)} unlocks after wk ${String(d.release_week).padStart(2)}  ${d.title}  (${Math.round(fs.statSync(d.file).size / 1024)} KB)`);
    }
    const total = defs.reduce((n, d) => n + fs.statSync(d.file).size, 0);
    console.log(`\n${defs.length} files, ${(total / 1024 / 1024).toFixed(2)} MB`);
    if (DRY) { console.log('(dry run: nothing written)'); return; }

    const envLine = fs.readFileSync(path.join(__dirname, '..', '.env'), 'utf8').split(/\r?\n/).find((l) => l.startsWith('DATABASE_URL='));
    const sql = neon(envLine.slice(13).trim().replace(/^["']|["']$/g, ''));
    const [course] = await sql`select id from courses where slug = ${COURSE_SLUG}`;
    if (!course) throw new Error(`Course ${COURSE_SLUG} not found`);
    for (const d of defs) {
        const data = fs.readFileSync(d.file);
        await sql`
            insert into course_week_files (course_id, week, release_week, position, kind, title, filename, content_type, data_base64, size_bytes, source_key)
            values (${course.id}, ${d.week}, ${d.release_week}, ${d.position}, ${d.kind}, ${d.title}, ${d.filename}, ${d.content_type}, ${data.toString('base64')}, ${data.length}, ${d.key})
            on conflict (course_id, source_key) do update set
                week = excluded.week, release_week = excluded.release_week, position = excluded.position, kind = excluded.kind,
                title = excluded.title, filename = excluded.filename, content_type = excluded.content_type,
                data_base64 = excluded.data_base64, size_bytes = excluded.size_bytes
        `;
    }
    const keys = defs.map((d) => d.key);
    const gone = await sql`delete from course_week_files where course_id = ${course.id} and not (source_key = any(${keys})) returning title`;
    console.log(`Imported ${defs.length} files into ${COURSE_SLUG}${gone.length ? `; removed ${gone.length} no longer in the folder` : ''}.`);
})().catch((e) => { console.error('FAILED:', e.message); process.exit(1); });
