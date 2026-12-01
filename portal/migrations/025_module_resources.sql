-- Run against your existing Neon database after 024_certificates.sql.
--   psql $DATABASE_URL -f migrations/025_module_resources.sql

-- Files and links attached to a course module: slide decks (HTML), practice
-- SQL files, PDFs, or external links. Uploaded from Contents -> course ->
-- module -> Files (admin-module-resources.js) and served to learners only
-- when they can open the module (module-resource.js), so paid material
-- isn't publicly downloadable. Stored as base64 text: files are small (a
-- deck is ~50 KB), and an upload is capped at 4 MB.
create table if not exists module_resources (
    id uuid primary key default gen_random_uuid(),
    module_id uuid not null references modules(id) on delete cascade,
    position int not null default 0,
    kind text not null check (kind in ('slides', 'sql', 'file', 'link')),
    title text not null,
    filename text,
    content_type text,
    data_base64 text,
    url text,
    size_bytes int,
    created_at timestamptz not null default now(),
    check ((kind = 'link' and url is not null) or (kind <> 'link' and data_base64 is not null))
);

create index if not exists module_resources_module_idx on module_resources(module_id, position);

-- Set on files added by a content import (tools/import-sql-foundations.js),
-- so a re-run replaces only its own files and never ones uploaded by hand.
alter table module_resources add column if not exists source_key text;

-- Stable id for modules created by a content import (e.g. 'sql-s05' for
-- SQL Foundations session 5), so re-running the import updates those
-- modules in place instead of adding duplicates. Null for modules made by
-- hand in the editor.
alter table modules add column if not exists source_key text;
create unique index if not exists modules_course_source_key_idx on modules(course_id, source_key) where source_key is not null;
