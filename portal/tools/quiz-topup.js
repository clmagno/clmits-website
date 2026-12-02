// Tops up the self-paced module quizzes to 8 questions each (the Data Engineering
// Masterclass standard). Existing questions are kept untouched; new ones are
// appended after them. Safe to re-run: a question whose prompt already exists in
// that quiz is skipped, so nothing is duplicated and admin edits are preserved.
//
//   node portal/tools/quiz-topup.js [--dry-run]
//
// Needs @neondatabase/serverless on NODE_PATH and DATABASE_URL in portal/.env.
// Numeric answers about carinderia_db were checked against the practice database,
// and code-output answers were checked by running the code (Python 3.12).
const fs = require('fs');
const path = require('path');
const { neon } = require('@neondatabase/serverless');

const DRY = process.argv.includes('--dry-run');
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const c = (s) => `<code>${esc(s)}</code>`;

// Key: "<course slug>#<module position>". Each question: [prompt, [options], correct index, explanation]
const Q = {
    // ================= Python Automation (Self-Paced) =================
    'python-automation-self-paced#1': [
        [`Ano ang mangyayari sa ${c('total = 250')} tapos ${c('print("Benta: " + total)')}?`,
            ['Lalabas ang "Benta: 250"', `${c('TypeError: can only concatenate str (not "int") to str')}`, 'Lalabas ang "Benta: "', 'Lalabas ang 250'], 1,
            `Hindi pwedeng pagdugtungin ang text at numero. Gamitin ang f-string: ${c('f"Benta: {total}"')}.`],
        [`Wala ang "Sinigang" sa ${c('menu')}. Ano ang ibabalik ng ${c('menu.get("Sinigang", 0)')}?`,
            ['KeyError', 'None', '0', '"Sinigang"'], 2,
            `Ang ${c('.get(key, default)')} ay hindi nagka-crash: ibinabalik nito ang default kapag wala ang key. Ang ${c('menu["Sinigang"]')} ang magka-KeyError.`],
        [`Ano ang output ng ${c('print(f"₱{2225:,}")')}?`,
            ['₱2225', '₱2,225', '₱2.225', '₱2,225.00'], 1,
            `Ang ${c(':,')} sa loob ng braces ay naglalagay ng comma sa libo. Pang-pera.`],
        [`Galing sa CSV ang ${c('"2"')} (text). Ano ang ${c('"2" * 3')}?`,
            ['6', `${c("'222'")}`, 'TypeError', `${c("'6'")}`], 1,
            `Inuulit ng ${c('*')} ang text, kaya walang error pero mali ang sagot. Laging ${c('int()')} muna ang galing sa file.`],
        ['Alin ang HINDI magandang i-automate?',
            ['Report na ginagawa gabi-gabi', 'Pag-aayos ng Downloads folder linggo-linggo', 'Isang beses lang na gawain na 5 minuto lang', 'Pag-check ng weather tuwing umaga'], 2,
            'Sulit ang automation kapag paulit-ulit at may pattern. Ang isang beses na gawain, mas mabilis pang gawin nang mano-mano.']
    ],
    'python-automation-self-paced#2': [
        [`Ano ang ${c('Path("Menu Board FINAL.png").stem')}?`,
            [`${c('"Menu Board FINAL.png"')}`, `${c('"Menu Board FINAL"')}`, `${c('".png"')}`, `${c('"png"')}`], 1,
            `${c('.name')} = buong pangalan, ${c('.stem')} = walang extension, ${c('.suffix')} = ang extension.`],
        [`Bakit ${c('p.suffix.lower()')} ang ginagamit bago hanapin sa dict ng extensions?`,
            ['Mas mabilis ang lowercase', 'Para mahuli rin ang .PNG, .JPG at iba pang naka-uppercase', 'Requirement ng pathlib', 'Para matanggal ang tuldok'], 1,
            'Iba ang ".JPG" sa ".jpg" para sa Python. Kapag hindi ini-lower, mapupunta sa "others" ang mga naka-uppercase.'],
        [`Para saan ang ${c('DRY_RUN = True')} sa isang script na naglilipat ng files?`,
            ['Para mas mabilis tumakbo', 'Para i-print muna ang plano nang walang ginagalaw na file', 'Para burahin ang mga lumang file', 'Para hindi na kailangan ng try/except'], 1,
            'Tingnan muna ang gagawin bago gawin. Kapag tama ang plano, saka i-False.'],
        [`Ano ang silbi ng ${c('exist_ok=True')} sa ${c('(DOWNLOADS / "images").mkdir(exist_ok=True)')}?`,
            ['Binubura ang folder kapag meron na', 'Hindi mag-e-error kahit meron na ang folder, kaya pwedeng patakbuhin ulit ang script', 'Gumagawa ng kopya ng folder', 'Sinasabi kung may laman ang folder'], 1,
            'Ang magandang automation ay ligtas patakbuhin nang paulit-ulit.'],
        [`Sa Windows, ano ang nangyayari kapag nagsulat ng CSV nang walang ${c('newline=""')} sa ${c('open()')}?`,
            ['Walang epekto', 'May blangkong linya sa pagitan ng bawat row', 'Mag-e-error ang csv.writer', 'Mawawala ang header'], 1,
            `Laging ${c('open(path, "w", encoding="utf-8", newline="")')} kapag gagamit ng csv module.`]
    ],
    'python-automation-self-paced#3': [
        [`Ano ang ginagawa ng ${c('params={"latitude": 14.52, "longitude": 121.05}')} sa ${c('requests.get(URL, params=...)')}?`,
            ['Ipinapadala bilang JSON body', `Idinadagdag sa URL bilang ${c('?latitude=14.52&longitude=121.05')}`, 'Inilalagay sa headers', 'Wala, pang-dokumentasyon lang'], 1,
            'Si requests na ang bumubuo ng question mark at ampersand. Huwag nang buuin ang URL nang mano-mano.'],
        [`Bakit dapat laging may ${c('timeout=10')} ang request?`,
            ['Para mas mabilis ang internet', 'Para hindi mag-hang habambuhay ang script kapag hindi sumasagot ang server', 'Para limitahan ang laki ng response', 'Requirement ng API'], 1,
            'Kapag walang timeout at nag-hang ang server, nag-hang din ang naka-schedule mong script, at walang makakaalam.'],
        [`404 ang response. Ano ang gagawin ng ${c('r.raise_for_status()')}?`,
            ['Wala, 200 lang ang tinitingnan', `Magre-raise ng ${c('HTTPError')} (404 Client Error)`, 'Uulitin ang request', 'Ibabalik ang None'], 1,
            'Mas mabuti ang malakas na error kaysa tahimik na maling data.'],
        [`Response: ${c('{"daily": {"time": ["2026-12-02", "2026-12-03"], "temperature_2m_max": [30.7, 31.1]}}')}. Ano ang ${c('data["daily"]["temperature_2m_max"][1]')}?`,
            ['30.7', '31.1', '"2026-12-03"', 'KeyError'], 1,
            'Curly braces → gamitin ang key; square brackets → gamitin ang index. Ang index 1 ay ang pangalawa (bukas).'],
        ['Nag-POST ka ng bagong order at 201 ang status. Ano ang ibig sabihin?',
            ['Created: nagawa ang ipinadala mo', 'Not Found', 'Kailangan ng token', 'Server error'], 0,
            '2xx = ayos (200 OK, 201 Created). 4xx = ikaw ang mali. 5xx = ang server ang may sira.']
    ],
    'python-automation-self-paced#4': [
        [`Gumagana ang script kapag pinindot mo, pero ${c('FileNotFoundError')} kapag naka-schedule. Ano ang pinaka-malamang na dahilan?`,
            ['Sira ang Task Scheduler', 'Relative path: ibang folder ang "current folder" ng scheduler (hal. System32)', 'Walang internet', 'Masyadong maaga ang oras'], 1,
            `Gamitin ang ${c('BASE = Path(__file__).resolve().parent')} at buuin ang lahat ng path mula doon.`],
        [`Ano ang laman ng ${c('BASE = Path(__file__).resolve().parent')}?`,
            ['Ang folder kung saan ka nag-run ng command', 'Ang folder kung nasaan ang script mismo', 'Ang home folder mo', 'Ang folder ng Python'], 1,
            'Hindi ito nagbabago kahit saan pa simulan ang script, kaya ligtas sa scheduler.'],
        [`Ano ang ibig sabihin ng cron na ${c('30 21 * * 1-5')}?`,
            ['9:30 PM, Lunes hanggang Biyernes', '9:30 AM, araw-araw', 'Tuwing 30 minuto mula 9 PM', 'Ika-21 ng buwan, 1:05'], 0,
            'Minuto 30, oras 21, kahit anong araw at buwan, araw ng linggo 1–5 (Lunes–Biyernes; 0 = Linggo).'],
        [`Naka-${c('0 22 * * *')} ang cron sa isang cloud server na UTC. Anong oras ’yan sa Pilipinas (UTC+8)?`,
            ['10:00 PM', '2:00 PM', '6:00 AM kinabukasan', '10:00 AM'], 2,
            '22:00 + 8 oras = 06:00 ng susunod na araw. Laging alamin ang timezone ng makina.'],
        [`Sa Task Scheduler: ${c("ModuleNotFoundError: No module named 'requests'")}, pero gumagana sa VS Code. Ano ang ayos?`,
            [`I-uninstall ang requests`, `Gamitin ang buong path ng tamang python.exe (makikita sa ${c('print(sys.executable)')})`, 'I-restart ang laptop', 'Gawing every(10).seconds ang schedule'], 1,
            'Ibang Python (o hindi ang venv) ang ginamit ng scheduler.']
    ],
    'python-automation-self-paced#5': [
        ['Nag-crash ang script. Saan unang titingin sa traceback?',
            ['Sa unang linya ("Traceback ...")', 'Sa huling linya: doon ang uri at dahilan ng error', 'Sa gitna', 'Sa line numbers lang'], 1,
            'Basahin mula sa baba: huling linya = ano ang nangyari; ang nasa taas = saan.'],
        [`Bakit delikado ang ${c('except: pass')}?`,
            ['Mabagal ito', 'Nilulunok ang lahat ng error, pati bugs tulad ng typo, kaya maling resulta nang walang bakas', 'Bawal ito sa Python 3', 'Wala, best practice ito'], 1,
            `Halimbawa: ${c('row["qyt"]')} (typo) → KeyError sa bawat row, lahat nilunok → report na ₱0. Saluhin lang ang inaasahan, at i-log.`],
        [`Bakit ${c('raise ValueError(...)')} kapag ${c('qty <= 0')}, kahit valid na int ang -1?`,
            ['Para mag-crash ang buong script', 'Business rule: tama para kay Python pero mali para sa negosyo, kaya ituring na sirang row', 'Requirement ng csv module', 'Para bumilis'], 1,
            'Ikaw mismo ang gumagawa ng error para sa data na mali sa negosyo, tapos sasaluhin ito ng except sa loop.'],
        [`Sa pinakataas ng script: ${c('except Exception: logging.exception("...")')} tapos ${c('raise')}. Bakit may ${c('raise')} pa?`,
            ['Para ulitin ang script', 'Para mag-exit nang may error ang script, kaya makikita ng scheduler (0x1) na pumalya', 'Para burahin ang log', 'Hindi kailangan, pwedeng tanggalin'], 1,
            'Naka-log na ang traceback, pero huwag magkunwaring ayos: dapat alam din ng scheduler.'],
        ['May retry function ka. Aling error ang HINDI sulit i-retry?',
            ['Timeout', 'ConnectionError (sinok ng internet)', '503 Service Unavailable', '404 Not Found'], 3,
            'Ang 404 ay hindi gagaling kahit ilang beses mo subukan. Ang timeout at 5xx ang madalas gumana sa pangalawang try.']
    ],
    'python-automation-self-paced#6': [
        ['Bakit dry run (save bilang .eml) ang default ng capstone script at kailangan pa ng --send?',
            ['Mas mabilis ang dry run', 'Para walang email na maipadala nang hindi sinasadya habang nagte-test', 'Hindi kaya ng Python magpadala nang walang --send', 'Requirement ng Gmail'], 1,
            'Ang delikadong aksyon (pagpapadala) ay dapat sinasadya. Tingnan muna ang .eml, saka mag-send.'],
        [`${c("SMTPAuthenticationError: (535, b'5.7.8 Username and Password not accepted ...')")}. Alin ang HINDI posibleng dahilan?`,
            ['Totoong Gmail password ang ginamit imbes na App Password', 'Naka-off ang 2-Step Verification', 'Lumang terminal na hindi pa nakabasa ng setx', 'Mali ang subject ng email'], 3,
            'Login ang pumalya, hindi ang laman ng email. App Password → setx → bagong terminal → subukan ulit.'],
        ['Walang sales file para sa araw na ’yon. Ano ang dapat gawin ng script?',
            ['Huwag nang gumawa ng kahit ano', 'Mag-crash nang tahimik', 'Mag-log ng ERROR at magpadala ng alert email', 'Gumawa ng report na ₱0'], 2,
            'Ang katahimikan ay hindi ibig sabihing ayos. Dapat malaman agad ng may-ari na may problema.'],
        [`Ano ang ${c('max(d, key=d.get)')} kung ${c('d = {"Adobo": 200, "Halo-halo": 75, "Gulaman": 60, "Fried Chicken": 120}')}?`,
            ['200', `${c('"Adobo"')}`, `${c('"Halo-halo"')}`, `${c('"Fried Chicken"')}`], 1,
            `Ibinabalik ang KEY na may pinakamalaking value. Kung ${c('max(d.values())')}, ang 200 ang lalabas.`],
        ['Saan dapat nakalagay ang Gmail App Password ng script?',
            ['Sa code, para madali', 'Sa environment variable (hal. GMAIL_APP_PASSWORD), hindi sa code o GitHub', 'Sa subject ng email', 'Sa log file'], 1,
            `Basahin gamit ang ${c('os.environ["GMAIL_APP_PASSWORD"]')}. Kapag na-leak, i-revoke at gumawa ng bago.`]
    ],

    // ================= GCP Cloud Engineer Prep (Self-Paced) =================
    'gcp-cloud-self-paced#1': [
        ['Alin ang tamang hierarchy ng GCP, mula pinakamalaki?',
            ['Project → Folder → Organization → Resource', 'Organization → Folders → Projects → Resources', 'Resource → Project → Folder → Organization', 'Zone → Region → Project → Organization'], 1,
            'Organization (kumpanya) → Folders (department, optional) → Projects (dito ang trabaho at billing) → Resources.'],
        [`Ano ang ${c('asia-southeast1-a')}?`,
            ['Isang region', 'Isang zone sa loob ng region na asia-southeast1 (Singapore)', 'Isang project ID', 'Isang machine type'], 1,
            'Ang region ay geographic area (asia-southeast1); ang -a, -b, -c ay mga zone sa loob nito.'],
        ['Alin ang mas angkop para sa automation at scripts?',
            ['Cloud Console (web)', 'gcloud CLI', 'Pareho lang palagi', 'Google Sheets'], 1,
            'Click-click ang Console, maganda sa pag-aaral. Ang gcloud CLI ay pwedeng ilagay sa script at ulit-ulitin.'],
        [`Ano ang ginagawa ng ${c('gcloud config set project PROJECT_ID')}?`,
            ['Gumagawa ng bagong project', 'Itinatakda ang default project ng mga susunod na gcloud command', 'Binubura ang project', 'Nagbabayad ng bill'], 1,
            'Para hindi mo na kailangang ilagay ang --project sa bawat command.'],
        ['Ano ang ibig sabihin ng "pay-as-you-go" sa cloud?',
            ['Fixed na bayad kada buwan', 'Babayaran mo lang ang aktwal na ginamit mo', 'Libre basta estudyante', 'Bayad muna ng isang taon'], 1,
            'Parang Grab: hindi mo binibili ang kotse, nagbabayad ka lang per ride.']
    ],
    'gcp-cloud-self-paced#2': [
        ['Para sa mabigat na processing (hal. video encoding), anong machine family?',
            ['General-purpose (e2, n2)', 'Compute-optimized (c2)', 'Memory-optimized (m2)', 'Shared-core'], 1,
            'Compute-optimized = mataas na CPU performance. Memory-optimized = malalaking in-memory databases.'],
        ['Anong machine family ang pang-karaniwang trabaho, balanced ang CPU at RAM?',
            ['General-purpose (e2, n2)', 'Compute-optimized (c2)', 'Memory-optimized (m2)', 'Accelerator (GPU)'], 0,
            'Ang general-purpose ang "set meal": balanced at pinaka-karaniwang gamitin.'],
        ['Ano ang custom machine type?',
            ['VM na libre', 'Ikaw mismo ang pumipili ng eksaktong dami ng vCPU at RAM', 'VM na may GPU', 'VM na walang disk'], 1,
            'Para kapag hindi sakto ang predefined na kombinasyon: "ala carte" mode.'],
        ['Ano ang kapalit ng malaking discount ng Spot VM?',
            ['Mas mabagal ang CPU', 'Pwede itong i-reclaim (patayin) ni Google anumang oras kapag kailangan ang capacity', 'Walang internet', 'Isang oras lang ang buhay'], 1,
            'Kaya pang-batch jobs na okay lang ma-interrupt, hindi pang-production website.'],
        ['Naka-STOP ang VM mo. May bayad pa rin ba?',
            ['Wala na kahit ano', 'Wala na sa vCPU at RAM, pero may bayad pa rin ang persistent disk (at reserved static IP kung meron)', 'Buo pa rin ang bayad', 'Doble ang bayad'], 1,
            'Kung hindi na kailangan, i-delete pati ang disk para tuluyang tumigil ang singil.']
    ],
    'gcp-cloud-self-paced#3': [
        ['Data na halos hindi na binubuksan pero kailangang itago nang ilang taon (legal). Anong storage class?',
            ['Standard', 'Nearline', 'Coldline', 'Archive'], 3,
            'Archive ang pinakamura sa storage, pero pinakamahal kunin. Pang-matagalang tago.'],
        ['Mga larawan ng website na binubuksan araw-araw. Anong storage class?',
            ['Standard', 'Nearline', 'Coldline', 'Archive'], 0,
            'Standard para sa madalas na access: walang retrieval fee at walang minimum na tagal ng storage.'],
        ['Ano ang trade-off ng mas "malamig" na storage class (Nearline → Coldline → Archive)?',
            ['Mas mahal ang storage, mas mura ang pagkuha', 'Mas mura ang storage, pero mas mahal ang pagkuha (retrieval) ng data', 'Walang pagkakaiba sa presyo', 'Mas mabagal ang upload lang'], 1,
            'Parang de-lata sa likod ng kusina: mura itago, pero may abala kapag kukunin.'],
        ['Ano ang pagkakaiba ng Cloud Storage at Persistent Disk?',
            ['Pareho lang', 'Cloud Storage = object storage na accessible kahit walang VM; Persistent Disk = disk na naka-attach sa VM', 'Ang Persistent Disk ay para sa larawan lang', 'Ang Cloud Storage ay para sa VMs lang'], 1,
            'Buckets/objects para sa files na kahit sino (na may permiso) ay maaabot; disk para sa operating system at data ng VM.'],
        [`Binigyan mo ng ${c('Storage Object Viewer')} ang ${c('allUsers')} sa isang bucket. Ano ang epekto?`,
            ['Ikaw lang ang makakakita', 'Public: kahit sino sa internet ay makakabasa ng objects', 'Mga nasa project lang', 'Walang epekto'], 1,
            'Ito ang klasikong "oops" sa cloud. Huwag gawing public ang bucket na may sensitive data.']
    ],
    'gcp-cloud-self-paced#4': [
        ['Ano ang service account?',
            ['Account ng admin', 'Account para sa application o program (hindi para sa tao)', 'Account para sa billing', 'Personal Gmail mo'], 1,
            'Ginagamit ng scripts at apps para mag-authenticate sa GCP.'],
        ['Mag-a-manage lang ng VMs ang bagong kasama. Anong role ang pinaka-angkop?',
            ['Owner', 'Editor', 'Predefined role na pang-Compute Engine lang (hal. Compute Instance Admin)', 'Walang role'], 2,
            'Ibigay lang ang kailangan. Ang Owner/Editor ay sobrang lawak.'],
        ['Kailan gagamit ng custom role?',
            ['Palagi', 'Kapag ang predefined roles ay sobrang kulang o sobra para sa kailangan', 'Kapag gusto mong mag-Owner', 'Hindi pwede sa GCP'], 1,
            'Pinipili mo ang eksaktong permissions.'],
        ['Owner ang service account ng isang script, at na-compromise ang script. Ano ang panganib?',
            ['Wala, script lang ’yan', 'Ang buong project ay nasa panganib', 'Isang VM lang ang apektado', 'Mababago lang ang billing'], 1,
            'Kaya least privilege kahit sa service accounts.'],
        ['Kailangan lang ni Juan na tumingin ng logs. Ano ang ibibigay?',
            ['Project Owner', 'Editor', 'Logs Viewer role', 'Billing Admin'], 2,
            'Least privilege: eksaktong access para sa trabaho, hindi na hihigit.']
    ],
    'gcp-cloud-self-paced#5': [
        ['Aling mga database engine ang suportado ng Cloud SQL?',
            ['MongoDB at Redis', 'MySQL, PostgreSQL at SQL Server', 'Oracle lang', 'BigQuery at Bigtable'], 1,
            'Relational databases ang Cloud SQL.'],
        ['Nag-install ka ng MySQL sa sarili mong VM. Sino ang bahala sa backups at patches?',
            ['Si Google', 'Ikaw (self-managed)', 'Wala nang kailangan', 'Ang Cloud SQL'], 1,
            'Sa Cloud SQL (managed), si Google ang bahala. Sa sariling VM, ikaw lahat.'],
        ['Saan nakatira ang isang subnet sa VPC?',
            ['Sa buong mundo', 'Sa isang specific na region', 'Sa isang VM lang', 'Sa isang bucket'], 1,
            'Global ang VPC, pero regional ang bawat subnet.'],
        ['Gusto mong ma-access ang web server mo gamit ang browser. Anong firewall rule?',
            ['Allow egress sa port 22', 'Allow ingress sa TCP 80 (HTTP) at 443 (HTTPS)', 'Deny lahat ng ingress', 'Wala, bukas na by default'], 1,
            'Bawal by default ang ingress sa bagong VPC. Kailangan ng explicit na allow rule.'],
        ['Ano ang pagkakaiba ng ingress at egress?',
            ['Pareho lang', 'Ingress = papasok na traffic; egress = palabas na traffic', 'Ingress = palabas; egress = papasok', 'Pang-storage lang ang mga ito'], 1,
            'Parehong pwedeng lagyan ng firewall rules.']
    ],
    'gcp-cloud-self-paced#6': [
        ['Gusto mong ma-notify kapag 100% ang CPU nang 10 minuto. Anong gagamitin?',
            ['Cloud Logging lang', 'Alerting policy sa Cloud Monitoring', 'Budget alert', 'IAM role'], 1,
            'Ang Monitoring ang nakabantay sa "ngayon" at nagpapadala ng alerts.'],
        ['May error kagabi at gusto mong malaman ang eksaktong nangyari. Saan titingin?',
            ['Cloud Logging', 'Billing reports', 'IAM', 'Cloud Storage'], 0,
            'Logging = "Ano ba talaga ang nangyari noon?"'],
        ['Umabot sa 100% ng budget ang spending mo. Kusa bang hihinto ang mga resources?',
            ['Oo, automatic', 'Hindi. Babala lang ang budget alert, maliban kung may sarili kang automation', 'Oo, pero sa susunod na buwan', 'Binubura ang project'], 1,
            'Notification lang ito. Ikaw pa rin ang dapat kumilos (o gumawa ng automation).'],
        ['Ano ang pinaka-karaniwang sanhi ng "bill shock" habang nag-aaral?',
            ['Masyadong maraming IAM users', 'VM o resource na naiwang tumatakbo at nakalimutan', 'Pagbukas ng Console', 'Pagbasa ng logs'], 1,
            'Laging i-stop o i-delete ang hindi na ginagamit.'],
        ['Paano bina-bill ang karamihan ng Compute Engine VMs?',
            ['Per buwan, buo', 'Per segundo (may 1-minute minimum)', 'Per araw', 'Per request'], 1,
            'Usage-based at pino ang sukat, kaya kahit maikling gamit ay maliit lang ang bayad.']
    ],

    // ================= SQL Foundations (Self-Paced) =================
    'sql-foundations-self-paced#1': [
        [`Ilang rows ang ibabalik ng ${c('SELECT * FROM customers;')} sa carinderia_db?`,
            ['7', '8', '12', '24'], 1,
            'Walong customers: Ana, Ben, Carlo, Dana, Eli, Fe, Gab at Hana.'],
        [`Para saan ang ${c(';')} sa dulo ng query?`,
            ['Pang-comment', 'Tapos na ang statement; naghihiwalay ng maraming query', 'Pang-multiply', 'Wala, design lang'], 1,
            'Kapag maraming query sa isang script, ang semicolon ang nagsasabi kung saan nagtatapos ang bawat isa.'],
        ['Sa DBeaver, paano patakbuhin ang query kung nasaan ang cursor?',
            ['Ctrl+S', 'Ctrl+Enter', 'F5 lang palagi', 'Alt+F4'], 1,
            'Ctrl+Enter = patakbuhin ang kasalukuyang statement. (Alt+X = buong script.)'],
        [`Ano ang ginagawa ng ${c('USE carinderia_db;')}?`,
            ['Gumagawa ng database', 'Pinipili ang database na gagamitin ng mga susunod na query', 'Binubura ang database', 'Nagba-backup'], 1,
            'Kapag hindi napili ang database, "No database selected" ang error.'],
        [`Sa ${c('menu_items')}, ano ang ${c('price')}?`,
            ['Row', 'Column', 'Table', 'Database'], 1,
            'Ang column ay isang katangian (presyo); ang row ay isang item.']
    ],
    'sql-foundations-self-paced#2': [
        [`Ano ang resulta ng ${c("SELECT price * 2 AS doble FROM menu_items WHERE item = 'Turon';")}?`,
            ['30', '60', '32', 'Error'], 1,
            '₱30 ang Turon. Pwedeng mag-math sa SELECT, at AS ang pangalan ng column.'],
        [`Ilang rows ang ${c('SELECT DISTINCT city FROM customers;')}?`,
            ['8', '5', '3', '1'], 1,
            'Taguig, Pasig, Makati, Quezon City at Manila: lima. Tinatanggal ng DISTINCT ang mga doble.'],
        [`Walang phone si Ben (NULL). Ano ang ${c("IFNULL(phone, 'wala')")} para sa kanya?`,
            ['NULL', `${c("'wala'")}`, 'Error', 'Blangko'], 1,
            'Pinapalitan ng IFNULL ang NULL ng ibinigay na value.'],
        ['Paano gumawa ng alias na may space (presyo ngayon) sa MySQL?',
            [`${c('price AS presyo ngayon')}`, `${c('price AS `presyo ngayon`')}`, `${c('price = presyo ngayon')}`, 'Hindi pwede ang space'], 1,
            'Kailangan ng backticks (o quotes) kapag may space ang alias.']
    ],
    'sql-foundations-self-paced#3': [
        [`Sino ang lalabas sa ${c("SELECT name FROM customers WHERE city = 'Taguig';")}?`,
            ['Ana at Dana', 'Ana lang', 'Ana, Dana at Eli', 'Walang lalabas'], 0,
            'Dalawang customer ang taga-Taguig.'],
        [`Ilang items ang ${c('WHERE price BETWEEN 40 AND 60')}?`,
            ['2', '3', '4', '5'], 2,
            'Inclusive ang BETWEEN: Softdrinks 40, Iced Tea 45, Leche Flan 55, Fries 60.'],
        [`Ilang customers ang ${c("WHERE city IN ('Pasig', 'Makati')")}?`,
            ['2', '3', '4', '5'], 2,
            "Ben at Eli (Pasig), Carlo at Gab (Makati). Mas maikli ang IN kaysa sunud-sunod na OR."],
        [`Ano ang lalabas sa ${c("SELECT item FROM menu_items WHERE item LIKE 'F%';")}?`,
            ['Fried Chicken at Fries', 'Fries lang', 'Lahat ng may letrang F', 'Walang lalabas'], 0,
            'Ang % ay "kahit anong kasunod". F% = nagsisimula sa F.'],
        [`Ilang rows ang ${c("WHERE category = 'Food' OR category = 'Drinks' AND price > 50")}?`,
            ['0', '3', '6', '9'], 2,
            `Nauuna ang AND bago ang OR: lahat ng 6 na Food + Drinks na lampas 50 (wala). Gumamit ng parentheses: ${c("(category = 'Food' OR category = 'Drinks') AND price > 50")}.`]
    ],
    'sql-foundations-self-paced#4': [
        [`Ano ang ${c('SELECT item FROM menu_items ORDER BY price DESC LIMIT 1;')}?`,
            ['Gulaman', 'Fried Chicken', 'Burger Steak', 'Adobo'], 1,
            '₱120 ang pinakamahal.'],
        ['Kung walang ASC o DESC sa ORDER BY, ano ang default?',
            ['DESC', 'ASC (pataas)', 'Random', 'Error'], 1,
            'Pataas (ASC) ang default.'],
        [`Ano ang 3 item sa ${c('ORDER BY price DESC LIMIT 3')}?`,
            ['Fried Chicken, Burger Steak, Adobo', 'Fried Chicken, Spaghetti, Palabok', 'Adobo, Palabok, Spaghetti', 'Gulaman, Turon, Softdrinks'], 0,
            '₱120, ₱110 at ₱100.'],
        [`Parehong ₱30 ang Gulaman at Turon. Bakit dapat may tie-breaker (hal. ${c('ORDER BY price, item_id')})?`,
            ['Para bumilis', 'Para pare-pareho ang pagkakasunod tuwing tatakbo ang query', 'Requirement ng MySQL', 'Para tanggalin ang tie'], 1,
            'Kapag tie, hindi garantisado ang order. Lalo na mahalaga sa pagination.']
    ],
    'sql-foundations-self-paced#5': [
        [`Ilang rows ang ${c('orders o JOIN menu_items m ON o.item_id = m.item_id')}?`,
            ['12', '24', '25', '288'], 1,
            'Bawat isa sa 24 na order ay may katugmang menu item.'],
        [`Bakit nag-eerror ang ${c('SELECT item_id FROM orders o JOIN menu_items m ON o.item_id = m.item_id;')}?`,
            ['Walang item_id', 'Ambiguous (1052): parehong may item_id ang dalawang table; isulat ang o.item_id o m.item_id', 'Mali ang JOIN', 'Kailangan ng GROUP BY'], 1,
            'Laging lagyan ng table alias ang column kapag may JOIN.'],
        ['Magkano ang kabuuang benta (SUM ng qty × price) gamit ang JOIN?',
            ['₱845', '₱2,225', '₱1,385', '₱2,000'], 1,
            '₱845 ang SUM ng presyo sa menu (walang saysay); ₱2,225 ang totoong benta.'],
        ['Ilang order ang galing sa mga customer na taga-Taguig (orders JOIN customers)?',
            ['2', '4', '6', '8'], 2,
            'Apat kay Ana at dalawa kay Dana.'],
        ['Ilang magkakaibang customer ang lalabas sa orders INNER JOIN customers?',
            ['8', '7', '24', '6'], 1,
            'Si Eli ay walang order, kaya hindi siya lalabas sa INNER JOIN.']
    ],
    'sql-foundations-self-paced#6': [
        ['Aling menu item ang lalabas sa menu_items LEFT JOIN orders ... WHERE o.order_id IS NULL?',
            ['Adobo', 'Leche Flan', 'Turon', 'Wala'], 1,
            'Walang umorder ng Leche Flan.'],
        [`Ilang rows ang ${c('menu_items m LEFT JOIN orders o ON o.item_id = m.item_id')}?`,
            ['12', '24', '25', '36'], 2,
            '24 na order + 1 row para sa Leche Flan na walang match.'],
        [`Ang ${c('A LEFT JOIN B')} ay katumbas ng?`,
            [`${c('A RIGHT JOIN B')}`, `${c('B RIGHT JOIN A')}`, `${c('A INNER JOIN B')}`, `${c('B LEFT JOIN A')}`], 1,
            'Ang "pinoprotektahan" na table ang nasa LEFT (o nasa RIGHT kapag RIGHT JOIN).'],
        ['Sa customers LEFT JOIN orders, ilang rows ang may NULL na order_id?',
            ['0', '1', '3', '8'], 1,
            'Isa: si Eli.']
    ],
    'sql-foundations-self-paced#7': [
        [`Ano ang ${c("SELECT ROUND(AVG(price), 2) FROM menu_items WHERE category = 'Drinks';")}?`,
            ['38', '38.33', '38.3333', '115'], 1,
            '(45 + 40 + 30) ÷ 3 = 38.333…, na-round sa 2 decimals.'],
        [`Ano ang ${c('SELECT COUNT(*), COUNT(DISTINCT customer_id) FROM orders;')}?`,
            ['24, 24', '24, 7', '7, 24', '8, 7'], 1,
            '24 na order lines, pero 7 lang ang magkakaibang umorder.'],
        [`Ano ang ${c('SELECT MIN(price), MAX(price) FROM menu_items;')}?`,
            ['30, 120', '40, 110', '0, 120', '30, 100'], 0,
            'Gulaman/Turon ₱30, Fried Chicken ₱120.'],
        [`Magkano ang ${c("SUM(o.qty * m.price) ... WHERE m.category = 'Dessert'")}?`,
            ['₱375', '₱495', '₱160', '₱1,385'], 1,
            'Halo-halo ₱375 + Turon ₱120 = ₱495.']
    ],
    'sql-foundations-self-paced#8': [
        ['Ano ang tamang logical order ng pagtakbo ng query?',
            ['SELECT → FROM → WHERE → GROUP BY → HAVING', 'FROM → WHERE → GROUP BY → HAVING → SELECT → ORDER BY', 'FROM → GROUP BY → WHERE → SELECT → HAVING', 'WHERE → FROM → SELECT → GROUP BY'], 1,
            'Kaya nasa HAVING ang filter sa grupo, at nasa WHERE ang filter sa rows.'],
        ['Ilang customer ang may total na benta na lampas ₱400 (GROUP BY ... HAVING)?',
            ['1', '2', '3', '4'], 1,
            'Carlo ₱435 at Hana ₱410.'],
        ['Aling araw ang may pinakamataas na benta (GROUP BY order_date)?',
            ['2026-11-02', '2026-11-05', '2026-11-06', '2026-11-08'], 1,
            '₱455 noong 2026-11-05.'],
        [`Inilagay mo ang ${c('SUM(o.qty * m.price) > 400')} sa WHERE. Ano ang mangyayari?`,
            ['Gagana nang normal', `Error 1111 (Invalid use of group function); ilipat sa HAVING`, '0 rows', 'Lahat ng rows'], 1,
            'Wala pang grupo sa oras ng WHERE, kaya wala pang SUM na makikita.'],
        ['Magkano ang benta ng Dessert sa GROUP BY category?',
            ['₱345', '₱495', '₱1,385', '₱2,225'], 1,
            'Food ₱1,385 · Drinks ₱345 · Dessert ₱495 (kabuuan ₱2,225).']
    ],
    'sql-foundations-self-paced#9': [
        ['Ilang item ang mas mahal sa average na presyo ng menu (WHERE price > (SELECT AVG(price) ...))?',
            ['4', '5', '6', '7'], 2,
            'Average ≈ ₱70.42: Fried Chicken, Spaghetti, Burger Steak, Palabok, Adobo at Halo-halo.'],
        [`Sino ang lalabas sa ${c('WHERE customer_id NOT IN (SELECT customer_id FROM orders)')}?`,
            ['Walang lalabas', 'Eli', 'Ben at Gab', 'Lahat'], 1,
            'Si Eli lang ang walang order.'],
        [`Bakit nag-eerror ang ${c("WHERE item_id = (SELECT item_id FROM menu_items WHERE category = 'Drinks')")}?`,
            ['Walang Drinks', 'Error 1242: higit sa isang row ang ibinalik ng subquery; gamitin ang IN', 'Bawal ang subquery sa WHERE', 'Kailangan ng alias'], 1,
            'Ang = ay para sa isang value lang. Tatlo ang Drinks.'],
        ['Bakit nag-eerror ang subquery sa FROM na walang pangalan?',
            ['Error 1248: bawat derived table ay kailangan ng alias', 'Bawal ang subquery sa FROM', 'Kailangan ng ORDER BY', 'Walang error'], 0,
            `Isulat: ${c('FROM (SELECT ...) AS t')}.`],
        ['May NULL sa listahang ibinalik ng subquery sa NOT IN. Ano ang mangyayari?',
            ['Normal pa rin', 'Walang row na lalabas, dahil hindi masasabing "hindi kasama" ang isang NULL', 'Error', 'Lahat ng rows ay lalabas'], 1,
            'Klasikong bitag. Gumamit ng NOT EXISTS, o salain ang NULL sa subquery.']
    ],
    'sql-foundations-self-paced#10': [
        ['Para saan ang AUTO_INCREMENT sa primary key?',
            ['Kusang nagbibigay ng susunod na numero sa bawat bagong row', 'Binibilang ang rows', 'Nagdo-doble ng rows', 'Nagde-delete ng luma'], 0,
            'Hindi mo na kailangang hulaan ang susunod na ID.'],
        ['Pwede bang NULL ang PRIMARY KEY?',
            ['Oo', 'Hindi; NOT NULL at UNIQUE ang primary key', 'Oo, isang beses lang', 'Depende sa table'], 1,
            'Kailangang may laman at kakaiba ang bawat primary key.'],
        ['Binura mo ang customer na may mga order pa. Anong error?',
            ['1062', '1451: hindi pwedeng burahin ang parent na may child pa', '1452', '1146'], 1,
            '1451 kapag binura ang parent; 1452 kapag nag-insert ng child na walang parent.'],
        ['Ilan ang PRIMARY KEY na pwede sa isang table?',
            ['Isa (pwedeng binubuo ng higit sa isang column)', 'Dalawa', 'Walang limit', 'Wala dapat'], 0,
            'Isang primary key lang, pero pwedeng composite (hal. order_id + item_id).']
    ],
    'sql-foundations-self-paced#11': [
        [`Nasa isang cell ang ${c("'Adobo, Rice, Iced Tea'")}. Anong normal form ang nilalabag?`,
            ['1NF: dapat isang value lang bawat cell', '2NF', '3NF', 'Walang nilalabag'], 0,
            'Hatiin sa magkakahiwalay na rows (o sa ibang table).'],
        ['Nakasulat ang phone ni Ana sa bawat order row niya. Nagpalit siya ng number. Anong problema?',
            ['Update anomaly: kailangang palitan sa maraming lugar, at may maiiwang luma', 'Mas mabilis ang query', 'Walang problema', 'Insert anomaly'], 0,
            'Isang lugar lang dapat ang phone: sa customers table.'],
        ['Many-to-many ang orders at menu items (maraming item kada order, maraming order kada item). Paano ito i-model?',
            ['Isang malaking table', 'Junction table (hal. order_items) na may dalawang foreign key', 'Ilagay lahat sa menu_items', 'Gumamit ng comma-separated na list'], 1,
            'Ang junction table ang nagdudugtong sa dalawa.'],
        ['May column na umaasa sa column na hindi key (hal. city → region). Anong normal form ang nilalabag?',
            ['1NF', '2NF', '3NF (transitive dependency)', 'Wala'], 2,
            'Ilipat ang city → region sa sariling table.'],
        ['Sa composite key (order_id, item_id), umaasa ang item_name sa item_id lang. Anong normal form ang nilalabag?',
            ['1NF', '2NF (partial dependency)', '3NF', 'Wala'], 1,
            'Dapat nasa menu_items ang item_name.']
    ],
    'sql-foundations-self-paced#12': [
        ['Sino ang top customer ayon sa kabuuang benta?',
            ['Hana', 'Carlo (₱435)', 'Ben', 'Fe'], 1,
            'Carlo ₱435, kasunod si Hana ₱410.'],
        ['Anong item ang may pinakamaraming nabentang piraso (SUM(qty))?',
            ['Turon', 'Halo-halo (5)', 'Spaghetti', 'Fried Chicken'], 1,
            'Halo-halo 5, Turon 4.'],
        ['Aling city ang may pinakamalaking benta?',
            ['Taguig', 'Makati (₱655)', 'Manila', 'Pasig'], 1,
            'Carlo ₱435 + Gab ₱220 = ₱655.'],
        ['Benta per category ang resulta mo. Paano mo masisigurong tama ito?',
            ['Tingnan kung maganda ang format', 'I-total ang lahat ng category at ikumpara sa kabuuang benta (₱2,225)', 'Patakbuhin ulit', 'Bilangin ang rows'], 1,
            'Sanity check: dapat tugma ang kabuuan ng mga bahagi sa kabuuan.']
    ],
    'sql-foundations-self-paced#13': [
        [`Ano ang mangyayari sa data ng ${c('orders')} kapag ${c('DROP VIEW barkada_totals;')}?`,
            ['Mabubura rin', 'Walang mangyayari; ang naka-save na query lang ang nabubura', 'Mabubura ang mga column', 'Magiging NULL'], 1,
            'Hindi kopya ng data ang view.'],
        ['Bakit gumagamit ng VIEW?',
            ['Para pabilisin ang INSERT', 'Para itago ang komplikadong JOIN/GROUP BY sa simpleng pangalan, at limitahan ang nakikita ng user', 'Para magkaroon ng backup', 'Para sa triggers'], 1,
            'Mas malinis ang query, at pwedeng ibigay ang access sa view lang.'],
        ['Nag-UPDATE ka sa view na may GROUP BY at SUM. Ano ang mangyayari?',
            ['Ia-update ang totals', 'Error: hindi updatable ang view na may aggregate', 'Ia-update ang orders', 'Walang mangyayari, walang error'], 1,
            'Updatable lang ang simpleng view (isang table, walang aggregate).'],
        ['Paano makikita ang listahan ng views sa MySQL?',
            [`${c("SHOW FULL TABLES WHERE Table_type = 'VIEW';")}`, `${c('SHOW VIEWS;')}`, `${c('LIST VIEWS;')}`, `${c('SELECT * FROM views;')}`], 0,
            `Pwede rin sa ${c('information_schema.VIEWS')}.`]
    ],
    'sql-foundations-self-paced#14': [
        [`Gusto mong i-uppercase ang pangalan bago ma-save. BEFORE o AFTER INSERT?`,
            ['AFTER', 'BEFORE, dahil doon pwede pang baguhin ang NEW', 'Pareho', 'Hindi pwede sa trigger'], 1,
            'Sa AFTER trigger, hindi na pwedeng baguhin ang NEW (error 1362).'],
        ['Sa INSERT trigger, may OLD ba?',
            ['Oo', 'Wala; NEW lang (walang lumang row sa insert)', 'OLD lang', 'Pareho silang NULL'], 1,
            'INSERT: NEW. DELETE: OLD. UPDATE: OLD at NEW.'],
        ['Nag-INSERT ka ng 3 rows sa isang statement. Ilang beses tatakbo ang FOR EACH ROW trigger?',
            ['1', '3', '0', 'Depende sa oras'], 1,
            'Kada row ang FOR EACH ROW.'],
        ['Paano makikita ang mga trigger sa database?',
            [`${c('SHOW TRIGGERS;')}`, `${c('LIST TRIGGERS;')}`, `${c('SELECT TRIGGERS;')}`, `${c('DESCRIBE TRIGGERS;')}`], 0,
            'Makikita rin sa information_schema.TRIGGERS.']
    ],
    'sql-foundations-self-paced#15': [
        ['Paano gawing re-runnable ang script na gumagawa ng procedure?',
            [`${c('DROP PROCEDURE IF EXISTS ...;')} bago ang CREATE`, `${c('CREATE OR REPLACE PROCEDURE')} sa MySQL 8`, 'I-restart ang MySQL', 'Hindi pwede'], 0,
            'Walang CREATE OR REPLACE PROCEDURE sa MySQL.'],
        ['Saan dapat ilagay ang DECLARE ng local variable sa procedure?',
            ['Kahit saan', 'Sa simula ng BEGIN...END block, bago ang ibang statements', 'Sa dulo', 'Sa labas ng procedure'], 1,
            'Error kapag nasa gitna ang DECLARE.'],
        ['Ano ang pagkakaiba ng stored procedure at stored function?',
            ['Pareho lang', 'Ang function ay nagbabalik ng isang value at pwedeng gamitin sa SELECT; ang procedure ay tinatawag gamit ang CALL', 'Ang procedure lang ang may parameters', 'Ang function ay para sa triggers lang'], 1,
            `Halimbawa: ${c('SELECT peso(price)')} kung function; ${c("CALL orders_of('Ana')")} kung procedure.`],
        ['Paano babasahin ang OUT parameter?',
            [`${c("CALL count_orders('Ana', @n); SELECT @n;")}`, `${c("SELECT count_orders('Ana');")}`, `${c("CALL count_orders('Ana') INTO n;")}`, 'Hindi mababasa'], 0,
            'Ilagay sa session variable (@n), tapos i-SELECT.']
    ],
    'sql-foundations-self-paced#16': [
        ['Ano ang "A" sa ACID?',
            ['Availability', 'Atomicity: lahat o wala', 'Accuracy', 'Authentication'], 1,
            'Kapag pumalya ang isang hakbang, bawiin lahat.'],
        ['Ano ang ginagawa ng START TRANSACTION sa autocommit?',
            ['Wala', 'Pansamantalang pinapatay ang autocommit hanggang COMMIT o ROLLBACK', 'Pinapabilis ang query', 'Binubura ang table'], 1,
            'Kaya pwedeng bawiin ang mga pagbabago.'],
        ['Nag-CREATE TABLE ka sa loob ng transaction, tapos ROLLBACK. Ano ang mangyayari?',
            ['Mababawi ang CREATE TABLE', 'Hindi; ang DDL ay may implicit commit sa MySQL', 'Error', 'Mabubura ang database'], 1,
            'DDL (CREATE, DROP, ALTER) ay hindi nababawi ng ROLLBACK sa MySQL.'],
        ['Aling storage engine ang sumusuporta sa transactions sa MySQL?',
            ['MyISAM', 'InnoDB', 'CSV', 'MEMORY'], 1,
            'InnoDB ang default sa MySQL 8.']
    ],
    'sql-foundations-self-paced#17': [
        ['May index ba agad ang PRIMARY KEY?',
            ['Oo, kusang may index', 'Wala, kailangang gumawa', 'Kapag lampas 1,000 rows lang', 'Sa InnoDB lang hindi'], 0,
            'Kaya mabilis ang paghahanap gamit ang id.'],
        [`Bakit hindi makakagamit ng index ang ${c("WHERE name LIKE '%na'")}?`,
            ['Bawal ang LIKE', 'Nagsisimula sa % (leading wildcard), kaya hindi alam kung saan magsisimula sa index', 'Masyadong maikli', 'Gagamit naman'], 1,
            `Ang ${c("LIKE 'Ana%'")} ay pwedeng gumamit ng index.`],
        ['Saan nakakatulong ang index?',
            ['Sa INSERT lang', 'Sa WHERE, JOIN at ORDER BY', 'Sa DROP TABLE', 'Wala'], 1,
            'Pero nagpapabagal ito ng INSERT at UPDATE.'],
        [`Bakit hindi magamit ang index sa ${c('WHERE YEAR(order_date) = 2026')}?`,
            ['Mali ang syntax', 'May function sa column; gumamit ng range: order_date >= ... AND < ...', 'Bawal ang YEAR', 'Gagamit naman'], 1,
            'Kapag binalot ng function ang column, hindi na direktang magamit ang index.']
    ],
    'sql-foundations-self-paced#18': [
        ['Anong keyword para sa CTE na tumatawag sa sarili (hal. counting 1 to 10)?',
            [`${c('WITH LOOP')}`, `${c('WITH RECURSIVE')}`, `${c('WITH REPEAT')}`, `${c('RECURSIVE CTE')}`], 1,
            'May anchor query at recursive part na pinagdudugtong ng UNION ALL.'],
        ['Pwede bang gamitin ng pangalawang CTE ang unang CTE sa parehong WITH?',
            ['Oo', 'Hindi', 'Kapag VIEW lang', 'Kapag may index'], 0,
            `Halimbawa: ${c('WITH a AS (...), b AS (SELECT ... FROM a) SELECT ... FROM b')}.`],
        ['Anong version ng MySQL ang may CTE?',
            ['5.6', '5.7', '8.0 pataas', 'Lahat'], 2,
            'Kaya MySQL 8 ang gamit sa course.'],
        ['Ano ang pangunahing pakinabang ng CTE kumpara sa nested subqueries?',
            ['Mas mabilis palagi', 'Mas madaling basahin: may pangalan ang bawat hakbang, mula taas pababa', 'Permanente ang resulta', 'Hindi na kailangan ng SELECT'], 1,
            'Parang mga hakbang sa recipe.']
    ],
    'sql-foundations-self-paced#19': [
        [`Sa ${c('OVER (PARTITION BY category ORDER BY price)')}, ano ang ginagawa ng PARTITION BY?`,
            ['Binubura ang rows', 'Hinahati ang rows sa mga grupo kung saan hiwalay ang computation', 'Nagso-sort lang', 'Nag-a-aggregate at nagko-collapse ng rows'], 1,
            'Parang GROUP BY, pero walang nawawalang rows.'],
        ['Anong function ang kumukuha ng value ng naunang row (hal. benta kahapon)?',
            [`${c('LEAD()')}`, `${c('LAG()')}`, `${c('PREV()')}`, `${c('FIRST()')}`], 1,
            'LAG = nauna; LEAD = susunod.'],
        ['Paano kunin ang pinakamahal na item kada category?',
            ['ORDER BY price DESC LIMIT 1', 'ROW_NUMBER() OVER (PARTITION BY category ORDER BY price DESC) sa CTE, tapos WHERE rn = 1', 'GROUP BY item', 'MAX(item)'], 1,
            'Ang LIMIT 1 ay isa lang para sa buong table.'],
        ['Anong version ng MySQL ang may window functions?',
            ['5.7', '8.0 pataas', '5.5', 'Wala sa MySQL'], 1,
            'Kasabay ng CTEs, dumating sa MySQL 8.0.']
    ],
    'sql-foundations-self-paced#20': [
        ['Bakit nasa isang TRANSACTION ang stock check, INSERT ng order at UPDATE ng stock?',
            ['Para bumilis', 'Para lahat o wala: hindi magkakaroon ng order na hindi nabawas sa stock', 'Requirement ng VIEW', 'Para sa index'], 1,
            'Atomicity: magkasama ang lahat ng hakbang.'],
        [`Ano ang ginagawa ng ${c("SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Ubos na'")}?`,
            ['Nagpi-print lang', 'Gumagawa ng sariling error na humihinto sa procedure/trigger', 'Nagko-COMMIT', 'Gumagawa ng log'], 1,
            '45000 = user-defined na error.'],
        ['Saan ilalagay ang logic na "place order" para pare-pareho itong magamit?',
            ['Sa isang VIEW', 'Sa isang stored procedure', 'Sa isang index', 'Sa isang CTE'], 1,
            'Isang CALL, parehong rules palagi.'],
        ['Bakit may FOREIGN KEY ang orders.item_id?',
            ['Para bumilis ang SELECT', 'Para hindi makapag-order ng item na wala sa menu_items', 'Para sa ORDER BY', 'Para sa triggers'], 1,
            'Error 1452 ang aabutin ng order para sa item na wala.']
    ]
};

const TARGET = 8;
(async () => {
    const envLine = fs.readFileSync(path.join(__dirname, '..', '.env'), 'utf8').split(/\r?\n/).find((l) => l.startsWith('DATABASE_URL='));
    const sql = neon(envLine.slice(13).trim().replace(/^["']|["']$/g, ''));
    let added = 0;
    for (const [key, questions] of Object.entries(Q)) {
        for (const [p, opts, correct] of questions) {
            if (correct < 0 || correct >= opts.length) throw new Error(`Bad answer index in ${key}: ${p}`);
        }
        const [slug, pos] = key.split('#');
        const [m] = await sql`select m.id, m.title from modules m join courses c on c.id = m.course_id where c.slug = ${slug} and m.position = ${+pos}`;
        if (!m) { console.log(`skip ${key}: module not found`); continue; }
        let [quiz] = await sql`select id from quizzes where module_id = ${m.id}`;
        if (!quiz && !DRY) [quiz] = await sql`insert into quizzes (module_id, title) values (${m.id}, ${`Module ${pos} Quiz`}) returning id`;
        const existing = quiz ? await sql`select position, prompt from quiz_questions where quiz_id = ${quiz.id} order by position` : [];
        const have = new Set(existing.map((r) => r.prompt));
        let next = existing.reduce((mx, r) => Math.max(mx, r.position), 0);
        const fresh = questions.filter(([p]) => !have.has(p));
        for (const [prompt, options, correct, explanation] of fresh) {
            next += 1;
            if (DRY) continue;
            const [q] = await sql`insert into quiz_questions (quiz_id, position, prompt, explanation) values (${quiz.id}, ${next}, ${prompt}, ${explanation}) returning id`;
            for (let j = 0; j < options.length; j++) {
                await sql`insert into quiz_options (question_id, position, label, is_correct) values (${q.id}, ${j + 1}, ${options[j]}, ${j === correct})`;
            }
        }
        added += fresh.length;
        const total = existing.length + fresh.length;
        console.log(`${slug.padEnd(28)} M${String(pos).padEnd(2)} ${String(existing.length).padStart(2)} + ${fresh.length} = ${total}${total === TARGET ? '' : '  (!)'}  ${m.title.slice(0, 50)}`);
    }
    console.log(`\n${DRY ? 'Would add' : 'Added'} ${added} questions.${DRY ? ' (dry run: nothing written)' : ''}`);
})().catch((e) => { console.error('FAILED:', e.message); process.exit(1); });
