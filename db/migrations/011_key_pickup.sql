-- Migration 011: when the hirer will collect the key (AJ, 21 Dec 2026).
-- Set when WAW is closed at the pick-up time and the hirer chose a time on an earlier WAW opening.
-- NULL = the key is collected at the pick-up time (or the booking predates this). Safe to run twice.
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS key_pickup_at TIMESTAMPTZ;
