-- Run against your existing Neon database after 018_manual_payments.sql.
--   psql $DATABASE_URL -f migrations/019_activities_and_submissions.sql

-- Graded work for live-bootcamp courses. An activity is curriculum-level
-- (set once per course, like courses.lesson_plan) -- e.g. "Week 3 Project:
-- Design a Retail Inventory Database". Each cohort student submits a link
-- (usually their GitHub repo) per activity; an admin scores it and leaves
-- feedback.
create table if not exists activities (
    id uuid primary key default gen_random_uuid(),
    course_id uuid not null references courses(id) on delete cascade,
    position int not null,
    title text not null,
    description text,
    -- Which week of the cohort it belongs to. Due date is derived per cohort:
    -- the day before the following week's class (see _lib/activities.js).
    -- null = no due date.
    week int check (week is null or week >= 1),
    max_points int not null default 100 check (max_points > 0),
    -- Skills a student demonstrates by completing it. Graded work builds
    -- each student's skill profile -- groundwork for matching them to job
    -- postings later.
    skills text[] not null default '{}',
    created_at timestamptz not null default now(),
    unique (course_id, position)
);

create index if not exists activities_course_idx on activities(course_id);

create table if not exists submissions (
    id uuid primary key default gen_random_uuid(),
    activity_id uuid not null references activities(id) on delete cascade,
    user_id uuid not null references users(id) on delete cascade,
    cohort_id uuid not null references cohorts(id) on delete cascade,
    url text not null,
    notes text,
    -- submitted: waiting for grading | graded: scored, locked |
    -- returned: sent back for revision (student can resubmit)
    status text not null default 'submitted' check (status in ('submitted', 'graded', 'returned')),
    score int check (score is null or score >= 0),
    feedback text,
    submitted_at timestamptz not null default now(),
    graded_at timestamptz,
    graded_by uuid references users(id) on delete set null,
    unique (activity_id, user_id, cohort_id)
);

create index if not exists submissions_cohort_idx on submissions(cohort_id);
create index if not exists submissions_user_idx on submissions(user_id);

-- The 12 weekly projects from the Cloud + Data Engineering Track outline.
insert into activities (course_id, position, title, description, week, skills)
select c.id, v.position, v.title, v.description, v.week, v.skills
from courses c
cross join (values
    (1, 'Week 1 Project: Custom Data Calculator',
        'Python Fundamentals — set up your dev environment, then use variables, loops, and logic to build a data calculator.',
        1, array['Python']),
    (2, 'Week 2 Project: Automated Weather Data Fetcher',
        'Advanced Python for Data — data structures, JSON/CSV file handling, and calling a weather API from a script.',
        2, array['Python', 'APIs', 'JSON']),
    (3, 'Week 3 Project: Retail Inventory Database',
        'SQL Database Mastery — design a relational database in PostgreSQL with joins and aggregations.',
        3, array['SQL', 'PostgreSQL', 'Database Design']),
    (4, 'Week 4 Project: Sales Performance Reporting Engine',
        'Advanced SQL & Modeling — window functions, CTEs, stored procedures, and a star schema.',
        4, array['SQL', 'Data Modeling']),
    (5, 'Week 5 Project: Raw Data Cleanup & Analysis Pipeline',
        'Data Manipulation with Pandas — clean, merge, and analyze a messy dataset.',
        5, array['Python', 'Pandas']),
    (6, 'Week 6 Project: End-to-End ETL Pipeline (API to Database)',
        'Building ETL Pipelines — automate moving data from an API into a database.',
        6, array['ETL', 'Python', 'SQL']),
    (7, 'Week 7 Project: Deploying Scripts to the Cloud',
        'Cloud Engineering 101 — cloud storage, IAM security, and serverless computing.',
        7, array['Cloud', 'GCP', 'IAM']),
    (8, 'Week 8 Project: Cloud Data Warehouse Setup & Dashboarding',
        'Modern Data Warehousing — BigQuery/Snowflake, columnar storage, and a dashboard on top.',
        8, array['BigQuery', 'Data Warehousing', 'Dashboarding']),
    (9, 'Week 9 Project: Automated Daily Data Ingestion System',
        'Orchestration with Airflow — DAGs, scheduling, and dependencies.',
        9, array['Airflow', 'Orchestration']),
    (10, 'Week 10 Project: Big Data Processing Job (1GB+ dataset)',
        'Big Data with Apache Spark — distributed processing with PySpark.',
        10, array['Spark', 'PySpark']),
    (11, 'Week 11 Project: Dockerizing Your Data Pipelines',
        'Containerization with Docker — reproducible environments for your pipelines.',
        11, array['Docker']),
    (12, 'Week 12 Capstone: Full-Stack Data Platform',
        'Your portfolio piece — Ingest → Process → Store → Visualize. Design, build, and present it.',
        12, array['Data Engineering', 'Python', 'SQL', 'ETL', 'Cloud', 'Airflow', 'Docker'])
) as v(position, title, description, week, skills)
where c.slug = 'cloud-de-bundle'
on conflict (course_id, position) do nothing;
