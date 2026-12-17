-- ============================================================
-- Migration 008: a sixth pick-up / drop-off photo, inside the bus
--
--   trip_photos.slot  allows 'cabin' (the passenger seats)
--
--   npm run db:migrate -- db/migrations/008_cabin_photo.sql
--
-- Safe on production: widens one CHECK constraint. No data changes. Can run twice.
-- "Keys back" (WAW tick) needs no migration: it uses bookings.keys_returned_at.
-- Single transaction.
-- ============================================================

BEGIN;

ALTER TABLE trip_photos DROP CONSTRAINT IF EXISTS trip_photos_slot_check;
ALTER TABLE trip_photos ADD CONSTRAINT trip_photos_slot_check
  CHECK (slot IN ('front', 'back', 'left', 'right', 'dash', 'cabin', 'damage'));

COMMIT;
