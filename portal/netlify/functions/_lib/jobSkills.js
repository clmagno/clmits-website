// Skill vocabulary shared by job postings and graded activities. The
// canonical names here match the skills on activities (migration 019), so
// "SQL" on a Week 3 project and "SQL" found in a job description are the
// same skill. Skills outside the curriculum (Kubernetes, dbt, ...) are still
// detected -- they show students what to learn next.

const SKILLS = [
    ['Python', /\bpython\b/i],
    ['SQL', /\bsql\b|\bt-sql\b/i],
    ['PostgreSQL', /\bpostgres(ql)?\b/i],
    ['Database Design', /database design|schema design|normali[sz]ation/i],
    ['Data Modeling', /data model(l)?ing|dimensional model|star schema|kimball/i],
    ['Pandas', /\bpandas\b/i],
    ['ETL', /\betl\b|\belt\b|data pipelines?|ingestion pipeline/i],
    ['APIs', /\brest(ful)? apis?\b|\bapis?\b/i],
    ['JSON', /\bjson\b/i],
    ['Cloud', /\bcloud\b|\baws\b|\bgcp\b|\bazure\b/i],
    ['GCP', /\bgcp\b|google cloud/i],
    ['AWS', /\baws\b|amazon web services|\bs3\b|\bredshift\b|\blambda\b/i],
    ['Azure', /\bazure\b/i],
    ['IAM', /\biam\b|identity and access/i],
    ['BigQuery', /\bbig ?query\b/i],
    ['Snowflake', /\bsnowflake\b/i],
    ['Data Warehousing', /data warehous|\bwarehouse\b|lakehouse|\bredshift\b|\bsnowflake\b|\bbig ?query\b/i],
    ['Dashboarding', /dashboard|\btableau\b|power ?bi|\blooker\b/i],
    ['Airflow', /\bairflow\b/i],
    ['Orchestration', /orchestrat|\bairflow\b|\bprefect\b|\bdagster\b/i],
    ['Spark', /\bspark\b|databricks/i],
    ['PySpark', /\bpyspark\b/i],
    ['Docker', /\bdocker\b|container/i],
    ['Data Engineering', /data engineer/i],
    // Beyond the curriculum -- surfaced as "learn next"
    ['Kubernetes', /\bkubernetes\b|\bk8s\b/i],
    ['dbt', /\bdbt\b/i],
    ['Kafka', /\bkafka\b/i],
    ['Terraform', /\bterraform\b/i],
    ['Git', /\bgit(hub|lab)?\b/i],
    ['Linux', /\blinux\b|\bbash\b/i],
    ['Machine Learning', /machine learning|\bml\b/i],
    ['Java', /\bjava\b/i],
    ['Scala', /\bscala\b/i]
];

const NAMES = SKILLS.map(([name]) => name);

function extractSkills(text) {
    const value = String(text || '');
    return SKILLS.filter(([, re]) => re.test(value)).map(([name]) => name);
}

// Only keep postings that look like data/cloud/automation work: at least
// one curriculum skill in the title, or two anywhere in the posting.
const CURRICULUM = new Set(NAMES.slice(0, NAMES.indexOf('Kubernetes')));
function isRelevant(title, skills) {
    const inTitle = extractSkills(title).filter((s) => CURRICULUM.has(s));
    const overall = skills.filter((s) => CURRICULUM.has(s));
    return inTitle.length >= 1 || overall.length >= 2;
}

const PH_FRIENDLY = /philippines|\bph\b|manila|\bapac\b|asia|anywhere|worldwide|global/i;

module.exports = { SKILLS: NAMES, extractSkills, isRelevant, PH_FRIENDLY };
