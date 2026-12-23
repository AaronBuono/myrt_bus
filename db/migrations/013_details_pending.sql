-- ============================================================
-- Migration 013: WAW can hold the bus with just dates, a name and a phone number (AJ, 23 Dec 2026)
--
--   bookings.details_pending          TRUE until the rest (driver, licence, destination, conditions)
--                                     is filled in. The key can't be handed over while it's TRUE.
--   bookings.conditions_accepted_at   may be NULL, but only while details_pending
--
--   npm run db:migrate -- db/migrations/013_details_pending.sql
--
-- Safe on production: every existing booking gets details_pending = FALSE. Run it BEFORE the code
-- that uses it is deployed. Can run twice. Single transaction.
-- ============================================================

BEGIN;

ALTER TABLE bookings ADD COLUMN IF NOT EXISTS details_pending BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE bookings ALTER COLUMN conditions_accepted_at DROP NOT NULL;

ALTER TABLE bookings DROP CONSTRAINT IF EXISTS bookings_details_complete;
ALTER TABLE bookings ADD CONSTRAINT bookings_details_complete CHECK (
  (details_pending OR conditions_accepted_at IS NOT NULL)
  AND NOT (details_pending AND status IN ('picked_up', 'returned'))
);

COMMIT;
