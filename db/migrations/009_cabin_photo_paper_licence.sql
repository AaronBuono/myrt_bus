-- ============================================================
-- Migration 009: a sixth pick-up / drop-off photo, and paper bookings without a licence
--
--   trip_photos.slot               allows 'cabin' (inside the bus, the passenger seats)
--   booking_drivers.licence_expiry may be NULL (old paper forms often lack it; other
--                                  missing paper details are stored as "")
--
--   npm run db:migrate -- db/migrations/009_cabin_photo_paper_licence.sql
--
-- Safe on production: widens one CHECK constraint and drops one NOT NULL. No data changes.
-- Can run twice.
-- "Keys back" (WAW tick) needs no migration: it uses bookings.keys_returned_at.
-- Single transaction.
-- ============================================================

BEGIN;

ALTER TABLE trip_photos DROP CONSTRAINT IF EXISTS trip_photos_slot_check;
ALTER TABLE trip_photos ADD CONSTRAINT trip_photos_slot_check
  CHECK (slot IN ('front', 'back', 'left', 'right', 'dash', 'cabin', 'damage'));

ALTER TABLE booking_drivers ALTER COLUMN licence_expiry DROP NOT NULL;

COMMIT;
