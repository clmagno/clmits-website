// Imports the "IT Project Management for Local Governments" course
// (slug lgu-project-management) from the "project passive" folder.
//
//   node portal/tools/import-lgu-pm.js "<path to project passive>" [--dry-run] [--show=7]
//
// Needs @neondatabase/serverless on NODE_PATH and DATABASE_URL in portal/.env,
// and migrations 036 (courses.is_private) and 037 (course assignments).
//
// Source folder: <project passive>/LGU Project Management/
//   course.json                slug, title, description
//   assignments.json           { NN: { title, rubric: [criterion, ...] } }: one workplace
//                              assignment per module; its instructions are the module's
//                              "## Apply it to your project" section
//   modules/NN.md              frontmatter (title, description) + reading
//   quizzes/part1..4.js        { N: [[prompt, [options], correctIndex, explanation], ...] }
//   toolkit/                   LGU-PM-Toolkit.xlsx + NN-*.docx templates (built by _build/*.py)
//
// The course is PRIVATE: only learners enrolled by an admin (plus staff) can
// see or open it. No module is a free preview.
//
// Safe to re-run: modules are matched by source_key (lgupm-NN) and files by
// module_resources.source_key, and assignments by activities.source_key, so a
// re-run updates readings, templates and assignments in place and keeps
// learner progress and submissions. A quiz is rebuilt only while nobody has
// attempted it; once there are attempts it is left alone (with a warning).
// Answer options are shuffled with a fixed seed, so a re-run gives the same order.
const fs = require('fs');
const path = require('path');

const ROOT = process.argv[2];
const DRY = process.argv.includes('--dry-run');
if (!ROOT || !fs.existsSync(ROOT)) throw new Error('Usage: node import-lgu-pm.js "<project passive folder>" [--dry-run]');

const DIR = path.join(ROOT, 'LGU Project Management');
const TOOLKIT = path.join(DIR, 'toolkit');
const WORKBOOK = 'PM-Toolkit.xlsx';
const WORKBOOK_MODULES = [1, 4, 6, 7, 8, 9, 10, 12, 13, 15, 16, 17, 18, 20, 22, 24];
const EXTRA_DOCS = { 13: ['09-Market-Research-Record.docx'] };   // templates reused by a later module
const MAX_BYTES = 4 * 1024 * 1024;   // same limit as module-resource uploads
const TYPES = {
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
};

const read = (p) => fs.readFileSync(p, 'utf8');
const two = (n) => String(n).padStart(2, '0');

function parseModule(file) {
    const text = read(file).replace(/\r\n/g, '\n');
    const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text);
    if (!m) throw new Error(`No frontmatter in ${file}`);
    const meta = {};
    for (const line of m[1].split('\n')) {
        const kv = /^(\w+):\s*(.*)$/.exec(line);
        if (kv) {
            let v = kv[2].trim();
            if (/^"[\s\S]*"$/.test(v)) v = v.slice(1, -1).replace(/\\"/g, '"');
            else if (/^'[\s\S]*'$/.test(v)) v = v.slice(1, -1).replace(/''/g, "'");
            meta[kv[1]] = v;
        }
    }
    if (!meta.title) throw new Error(`No title in ${file}`);
    return { title: meta.title, description: meta.description || '', reading: m[2].trim() };
}

// Deterministic shuffle (mulberry32 seeded by an FNV-1a hash of the key).
function seeded(key) {
    let h = 2166136261;
    for (const ch of key) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
    let a = h >>> 0;
    return () => {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
function shuffleOptions(options, correct, key) {
    const idx = options.map((_, i) => i);
    const rnd = seeded(key);
    for (let i = idx.length - 1; i > 0; i -= 1) {
        const j = Math.floor(rnd() * (i + 1));
        [idx[i], idx[j]] = [idx[j], idx[i]];
    }
    return idx.map((i) => ({ label: options[i], isCorrect: i === correct }));
}

const DOC_TITLES = {
    '02-Project-Brief.docx': 'Project Brief',
    '03-Phase-Gate-Checklist.docx': 'Phase Gate Checklist',
    '04-Business-Case.docx': 'Business Case',
    '05-Project-Charter.docx': 'Project Charter (ICT Office format)',
    '06-Project-Team-Order.docx': 'Project Team Order (draft for Legal)',
    '07-Requirements-and-Scope-Statement.docx': 'Requirements and Scope Statement',
    '09-Market-Research-Record.docx': 'Market Research Record',
    '11-Test-and-Acceptance-Plan.docx': 'Test and Acceptance Plan',
    '11-IT-Acceptance-Checklist.docx': 'IT Acceptance Checklist',
    '12-Meeting-Agenda-and-Minutes.docx': 'Meeting Agenda and Minutes',
    '14-Terms-of-Reference.docx': 'Terms of Reference',
    '15-Kickoff-and-Sprint-Agendas.docx': 'Kickoff and Sprint Meeting Agendas',
    '16-Status-Report.docx': 'Status Report',
    '17-Change-Request-Form.docx': 'Change Request Form',
    '18-Payment-and-Audit-Readiness-Checklist.docx': 'Payment and Audit Readiness Checklist',
    '19-GoLive-Turnover-and-Closeout-Checklist.docx': 'Go-Live, Turnover and Closeout Checklist',
    '19-Lessons-Learned-and-Final-Report.docx': 'Lessons Learned and Final Report',
    '21-Digital-Project-Readiness-Checklist.docx': 'Digital Project Readiness Checklist',
    '22-EGov-Compliance-Checklist.docx': 'E-Government Compliance Checklist',
    '23-Ethics-and-COI-Declaration.docx': 'Ethics and Conflict of Interest Declaration',
    '24-Project-Management-Plan.docx': 'Project Management Plan'
};
function titleFor(file) {
    const t = DOC_TITLES[file];
    if (!t) throw new Error(`No title for template ${file}: add it to DOC_TITLES`);
    return `${t} (Word template)`;
}

// ---------- build definitions ----------
const course = JSON.parse(read(path.join(DIR, 'course.json')));
const assignments = JSON.parse(read(path.join(DIR, 'assignments.json')));

// The module's "## Apply it to your project" section, without its heading.
function applySection(reading, n) {
    const m = /^## Apply it to your project[^\n]*\n([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(reading);
    if (!m) throw new Error(`Module ${n}: no "## Apply it to your project" section`);
    return m[1].trim();
}
const quizzes = {};
for (let p = 1; p <= 4; p += 1) Object.assign(quizzes, require(path.join(DIR, 'quizzes', `part${p}.js`)));
const toolkitFiles = fs.readdirSync(TOOLKIT);
if (!toolkitFiles.includes(WORKBOOK)) throw new Error(`Missing ${WORKBOOK}: run _build/build_workbook.py`);

const defs = [];
for (let n = 1; n <= 24; n += 1) {
    const mod = parseModule(path.join(DIR, 'modules', `${two(n)}.md`));
    const key = `lgupm-${two(n)}`;

    const resources = [];
    const docs = toolkitFiles.filter((f) => f.startsWith(`${two(n)}-`) && f.endsWith('.docx')).sort().concat(EXTRA_DOCS[n] || []);
    for (const f of docs) resources.push({ key: `${key}:${f.replace(/\.docx$/, '')}`, title: titleFor(f), file: path.join(TOOLKIT, f) });
    if (WORKBOOK_MODULES.includes(n)) resources.push({ key: `${key}:toolkit`, title: 'PM Toolkit (Excel workbook: all registers)', file: path.join(TOOLKIT, WORKBOOK) });
    for (const r of resources) {
        if (!fs.existsSync(r.file)) throw new Error(`Missing file: ${r.file}`);
        const size = fs.statSync(r.file).size;
        if (size > MAX_BYTES) throw new Error(`Too large (> 4 MB): ${r.file}`);
        r.size = size;
        r.filename = path.basename(r.file);
        r.type = TYPES[r.filename.split('.').pop()];
    }

    const q = quizzes[n];
    if (!Array.isArray(q) || q.length !== 10) throw new Error(`Module ${n}: expected 10 quiz questions, found ${q ? q.length : 0}`);
    const questions = q.map(([prompt, options, correct, explanation], i) => {
        if (!prompt || !Array.isArray(options) || options.length < 2 || !(correct >= 0 && correct < options.length)) throw new Error(`Module ${n} Q${i + 1}: malformed`);
        return { prompt, explanation: explanation || '', options: shuffleOptions(options, correct, `${key}:q${i + 1}`) };
    });

    const a = assignments[two(n)];
    if (!a || !a.title || !Array.isArray(a.rubric) || !a.rubric.length) throw new Error(`Module ${n}: missing title or rubric in assignments.json`);
    const instructions = applySection(mod.reading, n);
    const intro = /^\*\*Workplace assignment[^*]*\*\*\s*(.*)$/m.exec(instructions);
    const assignment = { title: a.title, rubric: a.rubric, instructions, description: intro ? intro[1].trim() : '' };

    defs.push({ n, key, ...mod, resources, assignment, quiz: { title: `Module ${n} Quiz`, questions } });
}

// ---------- apply ----------
(async () => {
    if (DRY) {
        console.log(`Course: ${course.slug}  "${course.title}"  (private)`);
        const dist = [0, 0, 0, 0, 0];
        for (const d of defs) {
            console.log(`${String(d.n).padStart(2)}. [${d.key}] ${d.title}  (reading ${Math.round(d.reading.length / 1000)}k chars, quiz ${d.quiz.questions.length})`);
            for (const r of d.resources) console.log(`       - ${r.title}  (${Math.round(r.size / 1024)} KB)`);
            console.log(`       * ${d.assignment.title}  (${d.assignment.rubric.length} criteria, ${d.assignment.instructions.length} chars)`);
            for (const qq of d.quiz.questions) dist[qq.options.findIndex((o) => o.isCorrect)] += 1;
        }
        console.log(`\nCorrect-answer position after shuffle (A, B, C, D, E): ${dist.join(', ')}`);
        const show = process.argv.find((a) => a.startsWith('--show='));
        if (show) {
            const d = defs.find((x) => x.n === Number(show.slice(7)));
            console.log(`\n----- module ${d.n} quiz -----`);
            d.quiz.questions.forEach((qq, i) => console.log(`${i + 1}. ${qq.prompt}\n${qq.options.map((o, j) => `   ${'ABCDE'[j]}. ${o.label}${o.isCorrect ? '  <-- correct' : ''}`).join('\n')}`));
        }
        console.log('\n(dry run: nothing written)');
        return;
    }

    const { neon } = require('@neondatabase/serverless');
    const envLine = read(path.join(__dirname, '..', '.env')).split(/\r?\n/).find((l) => l.startsWith('DATABASE_URL='));
    const sql = neon(envLine.slice(13).trim().replace(/^["']|["']$/g, ''));

    const [col] = await sql`select 1 as ok from information_schema.columns where table_name = 'courses' and column_name = 'is_private'`;
    if (!col) throw new Error('courses.is_private is missing: run migration 036 first');
    const [col37] = await sql`select 1 as ok from information_schema.columns where table_name = 'activities' and column_name = 'source_key'`;
    if (!col37) throw new Error('activities.source_key is missing: run migration 037 first');

    let [c] = await sql`select id from courses where slug = ${course.slug}`;
    if (c) {
        await sql`update courses set title = ${course.title}, description = ${course.description}, is_private = true,
                  requires_subscription = false, is_catalog_only = false where id = ${c.id}`;
        console.log(`Course updated: ${course.slug}`);
    } else {
        [c] = await sql`insert into courses (slug, title, description, is_catalog_only, requires_subscription, is_private)
                        values (${course.slug}, ${course.title}, ${course.description}, false, false, true) returning id`;
        console.log(`Course created: ${course.slug}`);
    }

    await sql`update modules set position = -1000 - position where course_id = ${c.id}`;
    await sql`update activities set position = -1000 - position where course_id = ${c.id}`;
    const keyed = new Map((await sql`select id, source_key from modules where course_id = ${c.id} and source_key is not null`).map((m) => [m.source_key, m]));

    for (const d of defs) {
        const prev = keyed.get(d.key);
        let id;
        if (prev) {
            id = prev.id;
            await sql`update modules set title = ${d.title}, description = ${d.description}, reading_content = ${d.reading},
                      position = ${d.n}, is_free_preview = false where id = ${id}`;
        } else {
            [{ id }] = await sql`insert into modules (course_id, position, title, description, reading_content, is_free_preview, source_key)
                                 values (${c.id}, ${d.n}, ${d.title}, ${d.description}, ${d.reading}, false, ${d.key}) returning id`;
        }

        await sql`delete from module_resources where module_id = ${id} and source_key is not null`;
        let pos = 0;
        for (const r of d.resources) {
            pos += 1;
            await sql`insert into module_resources (module_id, position, kind, title, filename, content_type, data_base64, size_bytes, source_key)
                      values (${id}, ${pos}, 'file', ${r.title}, ${r.filename}, ${r.type}, ${fs.readFileSync(r.file).toString('base64')}, ${r.size}, ${r.key})`;
        }
        await sql`update module_resources set position = ${pos} + position where module_id = ${id} and source_key is null`;

        let quizNote;
        const [quiz] = await sql`select id from quizzes where module_id = ${id}`;
        const [{ n: attempts }] = quiz ? await sql`select count(*)::int as n from quiz_attempts where quiz_id = ${quiz.id}` : [{ n: 0 }];
        if (attempts > 0) {
            quizNote = `quiz kept (${attempts} attempt(s) exist)`;
            console.warn(`   WARNING module ${d.n}: quiz has attempts; not rebuilt`);
        } else {
            if (quiz) await sql`delete from quizzes where id = ${quiz.id}`;
            const [{ id: quizId }] = await sql`insert into quizzes (module_id, title) values (${id}, ${d.quiz.title}) returning id`;
            for (let i = 0; i < d.quiz.questions.length; i += 1) {
                const qq = d.quiz.questions[i];
                const [{ id: qid }] = await sql`insert into quiz_questions (quiz_id, position, prompt, explanation)
                                                values (${quizId}, ${i + 1}, ${qq.prompt}, ${qq.explanation}) returning id`;
                for (let j = 0; j < qq.options.length; j += 1) {
                    await sql`insert into quiz_options (question_id, position, label, is_correct)
                              values (${qid}, ${j + 1}, ${qq.options[j].label}, ${qq.options[j].isCorrect})`;
                }
            }
            quizNote = `quiz ${quiz ? 'rebuilt' : 'created'}`;
        }
        const asg = d.assignment;
        const [act] = await sql`select id from activities where course_id = ${c.id} and source_key = ${d.key}`;
        if (act) {
            await sql`update activities set position = ${d.n}, module_id = ${id}, title = ${asg.title}, description = ${asg.description},
                      instructions = ${asg.instructions}, rubric = ${JSON.stringify(asg.rubric)}::jsonb, week = null where id = ${act.id}`;
        } else {
            await sql`insert into activities (course_id, position, title, description, week, max_points, module_id, instructions, rubric, source_key)
                      values (${c.id}, ${d.n}, ${asg.title}, ${asg.description}, null, 100, ${id}, ${asg.instructions}, ${JSON.stringify(asg.rubric)}::jsonb, ${d.key})`;
        }
        console.log(`${String(d.n).padStart(2)}. ${prev ? 'updated' : 'created'}  ${d.title}  (${d.resources.length} files, ${quizNote}, assignment ${act ? 'updated' : 'created'})`);
    }

    const others = await sql`select id from modules where course_id = ${c.id} and position < 0 order by position desc`;
    let next = defs.length;
    for (const m of others) { next += 1; await sql`update modules set position = ${next} where id = ${m.id}`; }
    const otherActs = await sql`select id from activities where course_id = ${c.id} and position < 0 order by position desc`;
    let nextAct = defs.length;
    for (const a of otherActs) { nextAct += 1; await sql`update activities set position = ${nextAct} where id = ${a.id}`; }
    console.log(`\nDone: ${defs.length} modules${others.length ? `, ${others.length} other module(s) moved after them` : ''}. The course is private: enroll learners from Admin > Courses.`);
})().catch((e) => { console.error('FAILED:', e.message); process.exit(1); });
