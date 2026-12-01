// Imports the SQL Foundations content from the "project passive" folder into
// the self-paced course (courses.slug = 'sql-foundations-self-paced').
//
//   node portal/tools/import-sql-foundations.js "<path to project passive>" [--dry-run]
//
// Needs @neondatabase/serverless on NODE_PATH and DATABASE_URL in portal/.env.
// Safe to re-run: modules are matched by modules.source_key and files by
// module_resources.source_key, so a re-run updates them in place, keeps
// quizzes and learner progress, and never touches files uploaded by hand.
//
// Course layout (20 modules):
//   1-12  "SQL Foundations 1on1" sessions S01-S12 -- slides, exercises (.sql),
//         reading built from the session notes (objective + best practices;
//         the teacher's timeline, answer key and pitfalls are left out).
//         The 6 modules that already existed are merged into the matching
//         sessions (their lesson text, quiz and progress are kept).
//         Episodes 1-10 of the YouTube series are attached as extra Taglish
//         slides + practice files on the session they match.
//   13-20 "Level Up" bonus modules from episodes 11-18.
const fs = require('fs');
const path = require('path');
const { neon } = require('@neondatabase/serverless');

const ROOT = process.argv[2];
const DRY = process.argv.includes('--dry-run');
if (!ROOT || !fs.existsSync(ROOT)) throw new Error('Usage: node import-sql-foundations.js "<project passive folder>" [--dry-run]');

const COURSE_SLUG = 'sql-foundations-self-paced';
const MARKER = '<!-- imported: sql-foundations (sections below are regenerated on re-import) -->';
// Existing modules (by their position before the first import) -> session they become.
const MERGE = { 1: 'sql-s01', 2: 'sql-s03', 3: 'sql-s05', 4: 'sql-s08', 5: 'sql-s09', 6: 'sql-s11' };
// Episodes 1-10 attached to the session they explain.
const EPISODES_FOR = { 'sql-s01': [1, 2], 'sql-s02': [6], 'sql-s05': [8], 'sql-s08': [9], 'sql-s09': [10], 'sql-s10': [3], 'sql-s11': [4, 5], 'sql-s12': [7] };

const read = (p) => fs.readFileSync(p, 'utf8');
const b64 = (p) => fs.readFileSync(p).toString('base64');
const stripEmoji = (s) => s.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '').replace(/\s+/g, ' ').trim();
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

function episodeDir(n) {
    const d = fs.readdirSync(ROOT).find((x) => x.startsWith(`Ep ${two(n)} - `));
    if (!d) throw new Error(`Episode ${n} folder not found`);
    return { dir: path.join(ROOT, d), name: d.replace(/^Ep \d+ - /, '') };
}
function episodeFiles(n) {
    const { dir, name } = episodeDir(n);
    const files = fs.readdirSync(dir);
    const deck = files.find((f) => / Presenter\.html$/.test(f));
    const sql = files.find((f) => /\.sql$/.test(f));
    return { dir, name, deck, sql };
}
function episodeResources(n, keyPrefix) {
    const { dir, name, deck, sql } = episodeFiles(n);
    const res = [];
    if (deck) res.push({ key: `${keyPrefix}:ep${two(n)}-slides`, kind: 'slides', title: `Video lesson slides: Ep. ${n} ${name} (Taglish)`, file: path.join(dir, deck) });
    if (sql) res.push({ key: `${keyPrefix}:ep${two(n)}-sql`, kind: 'sql', title: `Ep. ${n} practice file`, file: path.join(dir, sql) });
    return res;
}

// ---------- build the module definitions ----------
const S_ROOT = path.join(ROOT, 'SQL Foundations 1on1');
const sessionDirs = fs.readdirSync(S_ROOT).filter((d) => /^Session \d+ - /.test(d)).sort();
const defs = [];

sessionDirs.forEach((d, i) => {
    const n = i + 1;
    const key = `sql-s${two(n)}`;
    const dir = path.join(S_ROOT, d);
    const files = fs.readdirSync(dir);
    const notes = read(path.join(dir, files.find((f) => /_notes\.md$/.test(f))));
    const h1 = (/^# (.+)$/m.exec(notes) || [])[1] || d;
    const title = stripEmoji(h1.replace(/^Session \d+\s*[:·]\s*/, '').replace(/\s*\([^)]*\)\s*$/, ''));
    const objective = ((/\*\*Objective:\*\*\s*(.+)/.exec(notes) || [])[1] || '').trim();
    const keep = sections(notes).filter((s) => /best practices|logical order|common error|key numbers/i.test(s.heading));

    // Learner-facing summary from the teacher's objective ("By the end, the student can ...").
    const description = objective
        .replace(/^(by the end,\s*)?the student (can\s+)?/i, '')
        .replace(/, has loaded /, ', load ').replace(/, has /, ', get ').replace(/, and can /, ', and ')
        .replace(/^answers\b/i, 'Answer')
        .replace(/^./, (c) => c.toUpperCase());
    const study = [
        `1. **Open the slides** below (${'`'}Session ${two(n)} slides${'`'}) and go through them: **→ / Space** next, **N** for the notes.`,
        n === 1
            ? '2. **Set up your practice database:** install MySQL 8 + DBeaver, open `carinderia_db.sql` (below) in DBeaver, select all, and press **Alt+X**. Every module uses this database; re-running it resets the data.'
            : '2. Make sure **carinderia_db** is loaded (the `carinderia_db.sql` file is in Module 1). Re-run it anytime to reset the data.',
        `3. **Do the exercises** in the exercises file. Try each one first: the answers are below the spoiler line.`,
        (EPISODES_FOR[key] || []).length ? '4. Want it explained another way? Open the **video lesson slides** (Taglish) and their practice file.' : null
    ].filter(Boolean);

    const generated = [
        MARKER,
        description ? `## In this module\n${description}` : '',
        `## How to study this module\n${study.join('\n')}`,
        ...keep.map((s) => `## ${s.heading.replace(/\s*\((slide[^)]*|all verified[^)]*)\)/i, '')}\n${s.body}`)
    ].filter(Boolean).join('\n\n');

    const resources = [];
    if (n === 1) resources.push({ key: `${key}:carinderia-db`, kind: 'sql', title: 'Practice database: carinderia_db.sql (load this first)', file: path.join(S_ROOT, '_shared', 'carinderia_db.sql') });
    const deck = files.find((f) => /\.html$/.test(f));
    const ex = files.find((f) => /_exercises\.sql$/.test(f));
    if (deck) resources.push({ key: `${key}:slides`, kind: 'slides', title: `Session ${two(n)} slides: ${title}`, file: path.join(dir, deck) });
    if (ex) resources.push({ key: `${key}:exercises`, kind: 'sql', title: `Session ${two(n)} exercises + answers`, file: path.join(dir, ex) });
    for (const ep of EPISODES_FOR[key] || []) resources.push(...episodeResources(ep, key));

    defs.push({ key, position: n, title, description, generated, resources, freePreview: n === 1 });
});

for (let ep = 11; ep <= 18; ep++) {
    const key = `sql-ep${two(ep)}`;
    const { dir, name } = episodeFiles(ep);
    const pack = read(path.join(dir, fs.readdirSync(dir).find((f) => /_content_pack\.md$/.test(f))));
    const hook = ((/^Description:\s*\n(.+)$/m.exec(pack) || [])[1] || '').trim();
    const bullets = [];
    const after = pack.split(/Sa video na 'to:\s*\n/)[1] || '';
    for (const line of after.split(/\r?\n/)) {
        if (/^✅/.test(line)) bullets.push(line.replace(/^✅\s*/, '- '));
        else if (bullets.length) break;
    }
    const generated = [
        MARKER,
        hook ? `## Bakit 'to?\n${hook}` : '',
        bullets.length ? `## Sa module na 'to\n${bullets.join('\n')}` : '',
        "## Paano mag-aral\n1. Buksan ang **slides** sa ibaba (**→ / Space** next, **N** para sa notes).\n2. I-run ang **practice file** sa DBeaver (MySQL 8) at sabayan ang slides.\n3. Gawin ang challenge sa dulo bago tingnan ang sagot."
    ].filter(Boolean).join('\n\n');
    defs.push({
        key, position: ep + 2, title: `Level Up: ${name}`,
        description: stripEmoji(hook.split(/(?<=[.!?])\s/)[0] || name),
        generated, resources: episodeResources(ep, key), freePreview: false
    });
}

// ---------- apply ----------
function summarize() {
    for (const d of defs) {
        console.log(`${String(d.position).padStart(2)}. [${d.key}] ${d.title}${d.freePreview ? '  (free preview)' : ''}`);
        console.log(`      ${d.description.slice(0, 110)}`);
        for (const r of d.resources) console.log(`      - ${r.kind.padEnd(6)} ${r.title}  (${Math.round(fs.statSync(r.file).size / 1024)} KB)`);
    }
}

(async () => {
    if (DRY) {
        summarize();
        // --show=<key> prints that module's generated reading.
        const show = process.argv.find((a) => a.startsWith('--show='));
        if (show) {
            const d = defs.find((x) => x.key === show.slice(7));
            console.log(`\n----- reading for ${d.key} -----\n${d.generated}`);
        }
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
    // Park every position out of the way (unique course_id+position), then lay out 1..N.
    await sql`update modules set position = -1000 - position where course_id = ${course.id}`;

    const keyed = new Map((await sql`select id, source_key, reading_content from modules where course_id = ${course.id} and source_key is not null`).map((m) => [m.source_key, m]));
    for (const d of defs) {
        const prev = keyed.get(d.key);
        // Keep any lesson text written before the import marker (the merged modules' original reading).
        const lesson = prev && prev.reading_content ? prev.reading_content.split(MARKER)[0].trim() : '';
        const reading = lesson ? `${lesson}\n\n${d.generated}` : d.generated;
        let id;
        if (prev) {
            id = prev.id;
            await sql`update modules set title = ${d.title}, description = ${d.description}, reading_content = ${reading},
                      position = ${d.position}, is_free_preview = ${d.freePreview} where id = ${id}`;
        } else {
            [{ id }] = await sql`insert into modules (course_id, position, title, description, reading_content, is_free_preview, source_key)
                                 values (${course.id}, ${d.position}, ${d.title}, ${d.description}, ${reading}, ${d.freePreview}, ${d.key}) returning id`;
        }
        await sql`delete from module_resources where module_id = ${id} and source_key is not null`;
        let pos = 0;
        for (const r of d.resources) {
            pos += 1;
            const name = path.basename(r.file);
            const type = r.kind === 'slides' ? 'text/html; charset=utf-8' : 'text/plain; charset=utf-8';
            await sql`insert into module_resources (module_id, position, kind, title, filename, content_type, data_base64, size_bytes, source_key)
                      values (${id}, ${pos}, ${r.kind}, ${r.title}, ${name}, ${type}, ${b64(r.file)}, ${fs.statSync(r.file).size}, ${r.key})`;
        }
        // Hand-uploaded files go after the imported ones.
        await sql`update module_resources set position = ${pos} + position where module_id = ${id} and source_key is null`;
        console.log(`${String(d.position).padStart(2)}. ${prev ? 'updated' : 'created'}  ${d.title}  (${d.resources.length} files)`);
    }
    // Any module not from the import (made by hand) goes after the imported ones, order kept.
    const others = await sql`select id from modules where course_id = ${course.id} and position < 0 order by position desc`;
    let next = defs.length;
    for (const m of others) { next += 1; await sql`update modules set position = ${next} where id = ${m.id}`; }
    console.log(`\nDone: ${defs.length} imported modules${others.length ? `, ${others.length} other module(s) moved after them` : ''}.`);
})().catch((e) => { console.error('FAILED:', e.message); process.exit(1); });
