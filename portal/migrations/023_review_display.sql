-- Run against your existing Neon database after 022_reviews.sql.
--   psql $DATABASE_URL -f migrations/023_review_display.sql

-- How a review may appear on clmits.com, chosen by the student:
--   name      -- with their name, program, batch, and photos
--   anonymous -- as "Anonymous student" with the program only (no name,
--                batch, or photos -- in a small batch those could identify them)
--   private   -- never published; feedback for the instructor only
-- Replaces the single consent_public checkbox, which mixed "show my review"
-- with "show my name". Existing rows map consent -> 'name', none -> 'private'.
-- An admin can switch a private review to anonymous once the student agrees.
alter table reviews add column if not exists public_as text not null default 'private';
alter table reviews drop constraint if exists reviews_public_as_check;
alter table reviews add constraint reviews_public_as_check check (public_as in ('name', 'anonymous', 'private'));
update reviews set public_as = case when consent_public then 'name' else 'private' end;
