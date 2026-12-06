-- Auto-sync class materials from a dedicated Google Drive folder per cohort
-- (_lib/driveSync.js; hourly via drive-sync-scheduled.js, or "Sync now").

alter table cohorts add column if not exists sync_folder_id text;
alter table cohorts add column if not exists drive_synced_at timestamptz;
alter table cohorts add column if not exists drive_sync_error text;

-- Which Drive file a material came from (null = added by hand).
alter table cohort_materials add column if not exists drive_file_id text;
create unique index if not exists cohort_materials_drive_file_idx
    on cohort_materials(cohort_id, drive_file_id) where drive_file_id is not null;

-- Synced files an admin deleted in the portal: never re-added by the sync.
create table if not exists drive_sync_ignored (
    cohort_id uuid not null references cohorts(id) on delete cascade,
    drive_file_id text not null,
    created_at timestamptz not null default now(),
    primary key (cohort_id, drive_file_id)
);
