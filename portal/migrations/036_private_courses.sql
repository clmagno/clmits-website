-- Private courses: a course only the learners added to it can see or open
-- (e.g. a training built for one client, like the City of Taguig project
-- managers). Access comes from the existing enrollments table, filled by the
-- admin "Learners" panel; admins and facilitators can always open it.
-- A private course never shows on anyone else's dashboard, and its pages,
-- files and quizzes answer "not found" to everyone else.
alter table courses add column if not exists is_private boolean not null default false;

-- Who added the learner, so the panel can show it.
alter table enrollments add column if not exists added_by uuid references users(id) on delete set null;

create index if not exists enrollments_course_idx on enrollments (course_id);
