-- ============================================================
-- Migration 004 — two more booking sources for admin-entered bookings
--
--   'paper' = an old paper booking an admin has copied into the portal
--   'admin' = an admin took the booking directly (phone, in person)
--
-- The admin who entered it is already recorded in bookings.created_by_user_id.
--
--   npm run db:migrate -- db/migrations/004_booking_sources.sql
--
-- Safe on production: it only widens the list of allowed values, so every existing
-- row ('online' / 'waw') still passes. No data changes. Single transaction.
-- ============================================================

BEGIN;

ALTER TABLE bookings DROP CONSTRAINT IF EXISTS bookings_source_check;
ALTER TABLE bookings ADD CONSTRAINT bookings_source_check
  CHECK (source IN ('online', 'waw', 'paper', 'admin'));

COMMIT;
