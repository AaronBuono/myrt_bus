-- ============================================================
-- Migration 006 — "No smartphone" bookings
--
-- WAW staff or an admin can tick "No smartphone" when they book for a hirer who
-- can't do the photo check-in and check-out at the bus. For those bookings the
-- portal moves the booking along by itself:
--   * at the booked pick-up time:  confirmed -> picked_up  (auto_picked_up_at)
--   * at the booked return time:   picked_up -> returned   (auto_returned_at)
-- WAW can still record the key handover on an auto-picked-up booking.
-- The app applies these when any staff page loads (lib/queries/no-smartphone.ts).
--
--   npm run db:migrate -- db/migrations/006_no_smartphone.sql
--
-- Safe on production: adds columns with defaults and an index. No data changes.
-- Single transaction.
-- ============================================================

BEGIN;

ALTER TABLE bookings
  ADD COLUMN IF NOT EXISTS no_smartphone     BOOLEAN     NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS auto_picked_up_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS auto_returned_at  TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_bookings_no_smartphone_active
  ON bookings(pickup_at) WHERE no_smartphone AND status IN ('confirmed', 'picked_up');

COMMIT;
