// Quizzes for the SQL Foundations (Self-Paced) modules added by
// import-sql-foundations.js. Questions come from the session notes and
// episode content packs in "project passive" (the same facts the slides
// teach). Run:  node portal/tools/sql-foundations-quizzes.js
// (needs @neondatabase/serverless on NODE_PATH). Safe to re-run: modules
// that already have a quiz are skipped, so quizzes edited in the admin
// Quiz editor are never overwritten. Also renames every quiz in the course
// to "Module N Quiz" to match the current module order.
const fs = require('fs');
const path = require('path');
const { neon } = require('@neondatabase/serverless');

const c = (s) => `<code>${s}</code>`;
// [prompt, [options...], index of the correct option, explanation]
const QUIZZES = {
    'sql-s02': [
        [`Ano ang ibabalik ng ${c('SELECT DISTINCT category FROM menu_items;')} sa carinderia_db?`,
            ['12 rows, isa sa bawat item', '3 rows: Food, Drinks, Dessert', '1 row lang', 'Error, kailangan ng GROUP BY'], 1,
            'Tinatanggal ng DISTINCT ang mga duplicate, kaya tig-isang row lang ang bawat category.'],
        [`Nakalimutan ang comma: ${c('SELECT item price FROM menu_items;')}. Ano ang mangyayari?`,
            ['Syntax error 1064', 'Lalabas ang item at ang price', 'Walang error, pero ang "price" ay naging pangalan (alias) ng item column', 'Walang row na ibabalik'], 2,
            'Walang error kaya delikado: ang salitang pagkatapos ng column ay nagiging alias. Lagyan ng comma ang pagitan ng mga column.'],
        [`Ano ang resulta ng ${c("CONCAT(name, ' (', phone, ')')")} kapag NULL ang phone?`,
            ['NULL ang buong value', 'Pangalan lang ang lalabas', 'Lalabas ang "(NULL)"', 'Error'], 0,
            `Kapag may NULL sa CONCAT, NULL ang buong resulta. Gamitin ang ${c("IFNULL(phone, 'wala')")}.`],
        ['Paano papalitan ang header ng column na <code>price</code> para maging <code>presyo</code>?',
            [c('SELECT presyo = price FROM menu_items;'), c('SELECT price AS presyo FROM menu_items;'), c('SELECT price TO presyo FROM menu_items;'), c('RENAME price TO presyo;')], 1,
            'Ang AS ay nagbibigay ng alias sa column sa resulta lang. Hindi nito binabago ang table.']
    ],
    'sql-s04': [
        ['Bakit dapat laging may ORDER BY kapag gumagamit ng LIMIT?',
            ['Hindi gagana ang LIMIT kung walang ORDER BY', 'Kung walang ORDER BY, hindi garantisado ang pagkakasunod, kaya pwedeng iba-ibang rows ang lumabas', 'Mas mabilis ang query', 'Requirement ito ng DBeaver'], 1,
            'Walang garantisadong order ang rows kung walang ORDER BY. Ang "top 5" ay may saysay lang kapag alam mo kung paano naka-sort.'],
        [`Sa ${c('ORDER BY category, price DESC')}, alin ang naka-DESC?`,
            ['Pareho silang DESC', 'Category lang', 'Price lang; ascending pa rin ang category', 'Wala, ASC lahat'], 2,
            'Ang ASC/DESC ay para lang sa column bago nito. Isulat nang malinaw: <code>ORDER BY category ASC, price DESC</code>.'],
        ['Tig-4 rows bawat page. Ano ang para sa page 3?',
            [c('LIMIT 4 OFFSET 8'), c('LIMIT 4 OFFSET 12'), c('LIMIT 8 OFFSET 4'), c('LIMIT 3 OFFSET 4')], 0,
            'OFFSET = (page − 1) × size = (3 − 1) × 4 = 8. Lagyan din ng tie-breaker (hal. id) ang ORDER BY para pare-pareho ang pages.'],
        [`Bakit nag-eerror (1054) ang ${c('WHERE presyo > 100')} kung <code>presyo</code> ay alias sa SELECT?`,
            ['Tumatakbo ang WHERE bago ang SELECT, kaya hindi pa kilala ang alias', 'Bawal ang alias sa MySQL', 'Kailangan ng quotes ang presyo', 'Reserved word ang presyo'], 0,
            'Logical order: FROM → WHERE → SELECT → ORDER BY. Sa WHERE, ulitin ang expression mismo (hal. <code>price * 1.12 > 100</code>).']
    ],
    'sql-s06': [
        ['May 24 orders at 8 customers; si Eli lang ang walang order. Ilang rows ang <code>customers LEFT JOIN orders</code>?',
            ['24', '25', '8', '32'], 1,
            'Lahat ng 24 orders, plus si Eli na naka-NULL ang order columns dahil walang match. 24 → 25 = isang customer ang "na-rescue."'],
        ['Paano hanapin ang mga customer na hindi pa umoorder?',
            [`INNER JOIN orders ... ${c('WHERE o.order_id IS NULL')}`, `LEFT JOIN orders ... ${c('WHERE o.order_id IS NULL')}`, `LEFT JOIN orders ... ${c('WHERE o.order_id = NULL')}`, `RIGHT JOIN orders ... ${c('WHERE o.order_id IS NOT NULL')}`], 1,
            'LEFT JOIN para hindi mawala ang walang match, tapos <code>IS NULL</code> sa primary key ng right table.'],
        [`Inilagay mo sa WHERE ang filter sa right table (${c("o.order_date = '2026-11-07'")}). Ano ang mangyayari?`,
            ['Walang pagbabago', 'Nagiging parang INNER JOIN: nawawala ang mga customer na walang match', 'Error', 'Lahat ng rows ay may NULL'], 1,
            'Ang NULL ay hindi papasa sa WHERE filter. Ilagay ang filter sa ON para manatili ang lahat ng customers.'],
        [`Ano ang resulta ng ${c('WHERE phone = NULL')}?`,
            ['Mga customer na walang phone', '0 rows, at walang error', 'Error', 'Lahat ng customers'], 1,
            'Walang katumbas ang NULL, kahit ibang NULL. Gamitin ang <code>IS NULL</code> / <code>IS NOT NULL</code>.']
    ],
    'sql-s07': [
        ['Ano ang binibilang ng <code>COUNT(phone)</code>?',
            ['Lahat ng rows', 'Mga row na may laman ang phone (hindi kasama ang NULL)', 'Mga magkakaibang phone number lang', 'Ang total ng mga numero sa phone'], 1,
            '<code>COUNT(*)</code> = lahat ng rows; <code>COUNT(col)</code> = hindi kasama ang NULL; <code>COUNT(DISTINCT col)</code> = walang duplicate.'],
        ['Bakit mali ang <code>SUM(price)</code> para sa benta (sales)?',
            ['Hindi gumagana ang SUM sa decimals', 'Hindi nito kasama ang qty; dapat <code>SUM(o.qty * m.price)</code>', 'AVG dapat ang ginagamit', 'COUNT dapat ang ginagamit'], 1,
            'Kapag 2 Halo-halo ang order, dalawang beses ang presyo. Sa Drinks: ₱230 kung price lang, ₱345 kapag may qty.'],
        [`Ano ang ibig sabihin ng ${c('SQL Error [1140] ... nonaggregated column')}?`,
            ['May column sa SELECT na hindi naka-aggregate, pero walang GROUP BY', 'Wala ang table', 'Mali ang spelling ng SUM', 'Hinati sa zero'], 0,
            'Hal. <code>SELECT c.name, SUM(...)</code> na walang GROUP BY. Tanggalin ang column, o i-GROUP BY ito (Module 8).'],
        ['Paano tinatrato ng SUM at AVG ang NULL?',
            ['Ginagawang 0', 'Ini-ignore, hindi kasama sa computation', 'Nag-eerror', 'Ginagawang 1'], 1,
            'Hindi isinasama ang NULL sa SUM, AVG at COUNT(col). Iba ang resulta ng AVG kung gagawin mong 0 ang mga NULL.']
    ],
    'sql-s08': null, // existing quiz kept
    'sql-s10': [
        ['Anong error ang lalabas kapag nag-INSERT ka ng duplicate na PRIMARY KEY (o UNIQUE value)?',
            ['1062 Duplicate entry', '1452 Cannot add or update a child row', '1451 Cannot delete or update a parent row', '1048 Column cannot be null'], 0,
            '1062 = duplicate. Binabantayan ng PRIMARY KEY at UNIQUE na walang dalawang row na pareho.'],
        ['Nag-INSERT ka ng order para sa <code>customer_id = 9</code>, pero walang customer 9. Anong error?',
            ['1062', '1452: may FOREIGN KEY na nagbabantay', '1451', 'Walang error'], 1,
            '"Walang resibo ang multo." Hindi papayag ang FOREIGN KEY na may order para sa customer na wala.'],
        ['May orders ang isang menu item. Ano ang tamang order ng pag-delete?',
            ['I-delete muna ang menu item, tapos ang orders', 'I-delete muna ang orders (child), tapos ang menu item (parent)', 'Kahit alin, pareho lang', 'Hindi na pwedeng i-delete'], 1,
            'Insert: parent → child. Delete: child → parent. Kapag parent ang inuna, error 1451.'],
        ['Bakit mas mabuting gumamit ng surrogate INT key (hal. <code>customer_id</code>) kaysa phone o email bilang PRIMARY KEY?',
            ['Pwedeng magbago ang phone at email; ang surrogate key ay hindi', 'Masyadong mahaba ang phone number', 'Bawal ang text bilang key', 'Mas madaling i-type'], 0,
            'Ang natural keys (phone, email) ay nagbabago. Gawin silang UNIQUE, at gumamit ng INT na PRIMARY KEY.']
    ],
    'sql-s12': [
        ['Ano ang unang hakbang sa query checklist?',
            ['Isulat agad ang <code>SELECT *</code>', 'Basahin ang tanong: ano ang isang row ng sagot?', 'Gumawa ng index', 'Mag-GROUP BY'], 1,
            'Basahin muna ang tanong. Pagkatapos: piliin ang tables, JOIN sa tamang ON, WHERE, GROUP BY/HAVING, ORDER BY + LIMIT, at i-verify.'],
        ['Sa LEFT JOIN customers → orders, lumalabas na may 1 order si Eli kahit wala. Paano aayusin ang bilang?',
            [c('COUNT(o.order_id)'), c('COUNT(*)'), c('SUM(1)'), c('COUNT(c.customer_id)')], 0,
            'Binibilang ng <code>COUNT(*)</code> pati ang NULL row ni Eli. Ang <code>COUNT(o.order_id)</code> ay hindi nagbibilang ng NULL.'],
        ['Top 3 customers gamit ang <code>LIMIT 3</code>: pangatlo si Ben (₱350), pero ₱350 din si Fe. Ano ang aral?',
            ['Kusang isinasama ng LIMIT ang mga tie', 'Laging tingnan ang susunod na row, baka may tie', 'Gamitin ang LIMIT 2', 'Gawing ASC ang ORDER BY'], 1,
            'Pinuputol ng LIMIT kahit may tie. I-check ang sumunod na row (o gumamit ng RANK sa Level Up module).'],
        ['May "per" o "bawat" sa tanong (hal. "benta bawat category"). Ano ang kailangan mo?',
            ['GROUP BY (at HAVING kung may filter sa grupo)', 'ORDER BY', 'LIMIT', 'DISTINCT'], 0,
            '"Per / bawat" = isang row kada grupo, kaya GROUP BY. Ang filter sa grupo ay sa HAVING.']
    ],
    'sql-ep11': [
        ['Ano ang VIEW?',
            ['Kopya ng data sa ibang table', 'Naka-save na query na ginagamit na parang table', 'Backup ng database', 'Isang uri ng index'], 1,
            '"Ate, yung dati!" Naka-save ang tanong, at sa bawat tawag ay tumatakbo ito ulit.'],
        ['Nag-INSERT ka ng bagong order ni Dana. Ano ang mangyayari sa total niya sa view na <code>barkada_totals</code>?',
            ['Mananatiling luma hanggang i-refresh', 'Mag-a-update agad, dahil hindi kopya ang view', 'Mag-eerror ang view', 'Kailangang i-CREATE ulit ang view'], 1,
            'Bawat SELECT sa view ay kumukuha ng fresh na data, kaya agad nagbago ang total ni Dana (95 → 170 sa episode).'],
        ['Nag-CREATE VIEW ka ulit at lumabas ang <code>ERROR 1050 ... already exists</code>. Paano aayusin?',
            [c('CREATE OR REPLACE VIEW ...'), c('ALTER TABLE ...'), c('DELETE VIEW ...'), 'Wala, kailangang palitan ang pangalan'], 0,
            'Gamitin ang <code>CREATE OR REPLACE VIEW</code>, o <code>DROP VIEW IF EXISTS</code> bago mag-CREATE.'],
        ['Pwede bang i-JOIN ang isang VIEW sa ibang table?',
            ['Oo, ginagamit ito na parang table', 'Hindi, SELECT * lang', 'Sa UNION lang', 'Sa loob lang ng procedure'], 0,
            'Sa episode, ang <code>barkada_totals</code> ay ni-JOIN sa friends para makuha ang city ng bawat isa.']
    ],
    'sql-ep12': [
        ['Ano ang TRIGGER?',
            ['Naka-save na query na tinatawag mo', 'Code na kusang tumatakbo kapag may INSERT, UPDATE o DELETE sa table', 'Backup ng table', 'Isang uri ng index'], 1,
            '"Ate, ilista mo na lang!" Kusang kumikilos ang trigger kapag may nangyari sa table. Hindi mo ito tinatawag.'],
        ['Sa AFTER DELETE trigger, alin ang may laman ng row na binura?',
            [c('OLD'), c('NEW'), c('DELETED'), 'Pareho ang OLD at NEW'], 0,
            'INSERT → NEW, UPDATE → OLD at NEW, DELETE → OLD.'],
        ['Paano napipigilan ng BEFORE INSERT trigger ang presyong negative?',
            ['Gumagamit ito ng SIGNAL, kaya nag-eerror (1644) at hindi naiinsert ang row', 'Nagde-DELETE ito pagkatapos mag-insert', 'Gumagamit ng WHERE clause', 'Nagro-ROLLBACK ng buong database'], 0,
            'Ang <code>SIGNAL</code> ay naglalabas ng custom error, kaya hindi natutuloy ang INSERT.'],
        ['<code>ERROR 1359 Trigger already exists</code> sa MySQL. Ano ang ayos?',
            [c('CREATE OR REPLACE TRIGGER ...'), `${c('DROP TRIGGER IF EXISTS ...')}, tapos CREATE ulit`, c('ALTER TRIGGER ...'), c('RENAME TRIGGER ...')], 1,
            'Walang CREATE OR REPLACE TRIGGER sa MySQL. Mag-DROP muna, tapos CREATE. I-check gamit ang <code>SHOW TRIGGERS</code>.']
    ],
    'sql-ep13': [
        ['Paano tatawagin ang stored procedure na <code>orders_of</code> para kay Ana?',
            [c("CALL orders_of('Ana');"), c("SELECT orders_of('Ana');"), c("EXEC orders_of 'Ana';"), c("RUN orders_of('Ana');")], 0,
            'Ang procedure ay tinatawag gamit ang <code>CALL</code>.'],
        ['Ano ang pagkakaiba ng IN at OUT parameter?',
            ['IN = ibinibigay mo; OUT = sagot na ibinabalik sa isang variable (hal. @n)', 'IN = sagot; OUT = ibinibigay mo', 'Walang pagkakaiba', 'Ang OUT ay para lang sa error'], 0,
            'IN = bayad, OUT = sukli. Hal. <code>CALL count_orders(\'Ben\', @n); SELECT @n;</code>'],
        [`${c('CALL orders_of();')} → <code>ERROR 1318 Incorrect number of arguments</code>. Ano ang problema?`,
            ['Kulang o sobra ang ibinigay na parameters', 'Wala ang procedure', 'Mali ang spelling ng CALL', 'Walang permission'], 0,
            'Isang parameter ang hinihintay ng orders_of. Ibigay ang tamang bilang; para sa OUT, magbigay ng variable.'],
        ['Bakit kailangan ng <code>DELIMITER $$</code> kapag gumagawa ng procedure?',
            ['Para hindi matapos ang CREATE sa unang ; sa loob ng BEGIN...END', 'Para bumilis ang procedure', 'Kailangan ito para sa CALL', 'Para pangalanan ang parameters'], 0,
            'May mga ; sa loob ng body. Sa pansamantalang pagpalit ng delimiter, isang buong statement ang procedure.']
    ],
    'sql-ep14': [
        ['Ano ang ibig sabihin ng COMMIT at ROLLBACK sa isang transaction?',
            ['COMMIT = gawing permanente ang lahat; ROLLBACK = bawiin ang lahat', 'COMMIT = bawiin; ROLLBACK = i-save', 'Pareho silang nagse-save', 'Para lang sa SELECT ang dalawa'], 0,
            '"Lahat o wala." Pending ang mga utos sa pagitan ng START TRANSACTION at COMMIT.'],
        ['Nag-brownout bago ka nakapag-COMMIT. Ano ang mangyayari sa data?',
            ['Kalahati lang ang nai-save', 'Kusang ROLLBACK; babalik ito sa dati', 'Naka-COMMIT na ito', 'Masisira ang table'], 1,
            'Walang COMMIT = kusang ROLLBACK. Hindi mawawala ang ₱200 sa gitna ng padala.'],
        ['Nag-UPDATE ka nang walang START TRANSACTION, tapos nag-ROLLBACK. Ano ang mangyayari?',
            ['Babalik sa dati ang UPDATE', 'Walang epekto ang ROLLBACK, dahil naka-autocommit kaya nai-save na agad', 'Error', 'Ang huling SELECT lang ang babawiin'], 1,
            'Naka-autocommit ang MySQL. Mag-<code>START TRANSACTION</code> muna kung gusto mong may mababawi.'],
        ['Para saan ang SAVEPOINT?',
            ['Bumalik sa isang checkpoint sa loob ng transaction (ROLLBACK TO) nang hindi binabawi ang lahat', 'Mag-COMMIT ng kalahati lang', 'Tapusin ang transaction', 'Gumawa ng backup table'], 0,
            'Hal. <code>SAVEPOINT bayad_na</code> tapos <code>ROLLBACK TO bayad_na</code>. Nananatili ang nauna, nababawi ang huli.']
    ],
    'sql-ep15': [
        ['Sa EXPLAIN, lumabas ang <code>type: ALL</code> at <code>key: NULL</code>. Ano ang ibig sabihin?',
            ['Full table scan: walang index na nagamit, isa-isang tinitingnan ang rows', 'Ginamit ang lahat ng index', 'Error ang query', 'Walang row na nahanap'], 0,
            'Kapag may index na nagamit, makikita ang pangalan nito sa <code>key</code> at bababa ang <code>rows</code>.'],
        ['May composite index sa <code>(category, price)</code>. Aling WHERE ang HINDI makakagamit nito?',
            [c("category = 'Drinks'"), c('price = 75'), c("category = 'Dessert' AND price = 75"), c("category = 'Food' AND price > 100")], 1,
            'Leftmost prefix: parang phonebook, apelyido muna. Kapag walang category sa simula, hindi magagamit ang index.'],
        ['Bakit hindi dapat i-index ang lahat ng column?',
            ['Bumabagal ang INSERT at UPDATE dahil kailangang i-update ang bawat index', 'Nasisira ang SELECT', 'Isang index lang ang pwede kada table', 'May bayad ang index'], 0,
            'Bawat INSERT ay sumusulat din sa bawat index. I-index lang ang ginagamit sa WHERE, JOIN at ORDER BY.'],
        ['<code>ERROR 1061 Duplicate key name</code>. Ano ang tamang gawin sa MySQL?',
            [c('CREATE OR REPLACE INDEX ...'), `I-check gamit ang ${c('SHOW INDEX')}, tapos ${c('DROP INDEX')} bago mag-CREATE ulit`, c('ALTER INDEX ...'), 'Hindi na mababago'], 1,
            'Walang IF NOT EXISTS / OR REPLACE ang CREATE INDEX sa MySQL, kaya mag-DROP muna.']
    ],
    'sql-ep16': [
        ['Ano ang CTE (WITH)?',
            ['Permanenteng table', 'Pansamantalang resulta na may pangalan, buhay lang sa loob ng iisang query', 'Isang uri ng VIEW na naka-save', 'Isang index'], 1,
            '"Hiwa muna, bago luto!" Inihahanda ang sangkap sa mangkok, tapos hugas na pagkatapos ng isang query.'],
        ['Paano isusulat ang dalawang CTE sa isang query?',
            [c('WITH a AS (...), b AS (...) SELECT ...'), c('WITH a AS (...) WITH b AS (...) SELECT ...'), c('WITH a, b AS (...) SELECT ...'), 'Hindi pwede ang dalawa'], 0,
            'Isang WITH lang, at comma ang pagitan ng bawat CTE.'],
        ['Ginamit mo ang CTE na <code>totals</code> sa hiwalay na query, at lumabas ang <code>ERROR 1146 Table ... doesn\'t exist</code>. Bakit?',
            ['Para lang sa query kung saan ito dineklara ang CTE; isama ulit ang WITH o gumawa ng VIEW', 'Kailangan ng COMMIT', 'Mali ang spelling', 'Kailangan ng index'], 0,
            'Nawawala ang CTE pagkatapos ng ;. Kung paulit-ulit mong gagamitin, gawin itong VIEW.'],
        ['Kailan CTE ang gagamitin, at kailan VIEW?',
            ['CTE kung para sa isang query lang; VIEW kung paulit-ulit gagamitin', 'VIEW kung isang query lang; CTE kung paulit-ulit', 'Pareho lang palagi', 'CTE lang ang pwede sa SELECT'], 0,
            'Rule ng episode: isang query lang? CTE. Paulit-ulit? VIEW.']
    ],
    'sql-ep17': [
        ['Ano ang pagkakaiba ng GROUP BY at ng window function (<code>SUM(price) OVER (PARTITION BY name)</code>)?',
            ['Pareho silang nagko-collapse ng rows', 'Hindi nagko-collapse ng rows ang window function: 10 orders, 10 rows pa rin, pero may total kada tao', 'Mas kaunti ang rows ng window function', 'Para lang sa numbers ang window function'], 1,
            '"Sumilip sa bintana!" Bawat order ay nasa sariling row pero kita ang total ng grupo. Sa GROUP BY, 10 → 4 rows.'],
        ['May tie sa ika-5 at ika-6 (parehong ₱75), tapos ang susunod ay ika-7. Ano ang ROW_NUMBER, RANK at DENSE_RANK?',
            ['ROW_NUMBER 5,6,7 · RANK 5,5,7 · DENSE_RANK 5,5,6', 'ROW_NUMBER 5,5,7 · RANK 5,6,7 · DENSE_RANK 5,5,6', 'Pare-pareho: 5,5,6', 'ROW_NUMBER 5,5,6 · RANK 5,5,7 · DENSE_RANK 5,6,7'], 0,
            'ROW_NUMBER = laging magkaiba. RANK = pareho sa tie, tapos may laktaw. DENSE_RANK = pareho sa tie, walang laktaw.'],
        [`Bakit nag-eerror (1054 Unknown column 'rn') ang ${c('WHERE rn = 1')} kung <code>rn</code> ay galing sa ROW_NUMBER() sa SELECT?`,
            ['Tumatakbo ang WHERE bago ang SELECT; ilagay ang window query sa CTE o subquery', 'Reserved word ang rn', 'Kailangan ng quotes', 'Kailangan ng GROUP BY'], 0,
            'Order: FROM → WHERE → SELECT. Gawin muna ang rn sa CTE (Module 18), tapos i-filter sa labas.'],
        ['Alin ang nagbibigay ng running total ("kaha ni Ate")?',
            [c('SUM(price) OVER (ORDER BY id)'), c('SUM(price) GROUP BY id'), c('RANK() OVER (ORDER BY price)'), c('COUNT(*) OVER (PARTITION BY id)')], 0,
            'Kapag may ORDER BY sa loob ng OVER, nag-iipon ang SUM pababa: 120, 205, 250 ... 735.']
    ],
    'sql-ep18': [
        ['Sa <code>place_order</code> (START TRANSACTION, stock check, SIGNAL, COMMIT), ano ang mangyayari kapag ubos na ang stock?',
            ['Naiinsert pa rin ang order, -1 ang stock', 'Nag-eerror ("Ubos na, pasensya na!"), naro-ROLLBACK, at walang order at walang log na nadagdag', 'Kalahati lang ng order ang nai-save', 'Warning lang, tuloy ang order'], 1,
            'Lahat o wala: dahil hindi natuloy ang INSERT, hindi rin tumakbo ang trigger. Hindi nagbago ang total sales.'],
        ['<code>INSERT INTO orders (name, item_id) VALUES (\'Dana\', 99)</code> → <code>ERROR 1452</code>. Bakit?',
            ['Duplicate na order', 'Wala pang item 99 sa menu_items; i-insert muna ang parent bago ang child', 'Puno na ang table', 'Error sa trigger'], 1,
            'Binabantayan ng FOREIGN KEY ang relationship: parent muna, bago child.'],
        ['Sa POS, alin ang kusang nagsusulat ng bawat bagong order sa <code>orders_log</code>?',
            ['VIEW', 'TRIGGER', 'INDEX', 'CTE'], 1,
            'Ang AFTER INSERT trigger ang "kuwaderno ni Ate." Hindi na kailangang mag-INSERT sa log nang mano-mano.'],
        ['Alin ang ginamit para sa sales dashboard na laging updated ang laman?',
            ['VIEW', 'TRANSACTION', 'INDEX', 'SAVEPOINT'], 0,
            'Ang VIEW (hal. <code>sales_report</code>) ay naka-save na tanong na laging kumukuha ng bagong data.']
    ]
};

(async () => {
    const envLine = fs.readFileSync(path.join(__dirname, '..', '.env'), 'utf8').split(/\r?\n/).find((l) => l.startsWith('DATABASE_URL='));
    const sql = neon(envLine.slice(13).trim().replace(/^["']|["']$/g, ''));
    const modules = await sql`
        select m.id, m.position, m.title, m.source_key, q.id as quiz_id
        from modules m join courses c on c.id = m.course_id
        left join quizzes q on q.module_id = m.id
        where c.slug = 'sql-foundations-self-paced'
        order by m.position
    `;
    for (const m of modules) {
        const questions = QUIZZES[m.source_key];
        if (m.quiz_id) {
            await sql`update quizzes set title = ${`Module ${m.position} Quiz`} where id = ${m.quiz_id}`;
            console.log(`${String(m.position).padStart(2)}. kept quiz (renamed "Module ${m.position} Quiz")  ${m.title}`);
            continue;
        }
        if (!questions) { console.log(`${String(m.position).padStart(2)}. no quiz defined  ${m.title}`); continue; }
        const [quiz] = await sql`insert into quizzes (module_id, title) values (${m.id}, ${`Module ${m.position} Quiz`}) returning id`;
        for (let i = 0; i < questions.length; i++) {
            const [prompt, options, correct, explanation] = questions[i];
            const [q] = await sql`insert into quiz_questions (quiz_id, position, prompt, explanation) values (${quiz.id}, ${i + 1}, ${prompt}, ${explanation}) returning id`;
            for (let j = 0; j < options.length; j++) {
                await sql`insert into quiz_options (question_id, position, label, is_correct) values (${q.id}, ${j + 1}, ${options[j]}, ${j === correct})`;
            }
        }
        console.log(`${String(m.position).padStart(2)}. created quiz (${questions.length} questions)  ${m.title}`);
    }
})().catch((e) => { console.error('FAILED:', e.message); process.exit(1); });
