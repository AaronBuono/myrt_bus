-- ============================================================
-- Migration 002 — launch: additional drivers, staff (WAW) bookings, staff invites
--
--   npm run db:migrate -- db/migrations/002_launch.sql
--
-- Run it on a Neon branch first. Single transaction: if any step fails nothing changes.
-- Fresh databases get all of this from db/schema.sql directly.
-- ============================================================

BEGIN;

-- ── 1. Up to 3 additional drivers per booking (position 0 = main driver) ──

ALTER TABLE booking_drivers DROP CONSTRAINT booking_drivers_booking_id_key;
ALTER TABLE booking_drivers ADD COLUMN position SMALLINT NOT NULL DEFAULT 0 CHECK (position BETWEEN 0 AND 3);
ALTER TABLE booking_drivers ADD CONSTRAINT booking_drivers_booking_position_key UNIQUE (booking_id, position);

-- ── 2. Who made the booking: the public online, or WAW staff on a hirer's behalf ──

ALTER TABLE bookings
  ADD COLUMN source             TEXT    NOT NULL DEFAULT 'online' CHECK (source IN ('online', 'waw')),
  ADD COLUMN created_by_user_id UUID    REFERENCES users(id),
  ADD COLUMN on_behalf          BOOLEAN NOT NULL DEFAULT FALSE;

-- ── 3. Staff invites: an admin invites an email + role; signing in with that verified email claims it ──

CREATE TABLE staff_invites (
  id                  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  email               TEXT        NOT NULL,
  display_name        TEXT        NOT NULL,
  role                user_role   NOT NULL,
  token_hash          TEXT        NOT NULL UNIQUE,   -- SHA-256 of the link token
  invited_by_user_id  UUID        REFERENCES users(id),
  expires_at          TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '48 hours',
  used_at             TIMESTAMPTZ,
  revoked_at          TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- One open invite per email.
CREATE UNIQUE INDEX idx_staff_invites_open_email ON staff_invites (LOWER(email)) WHERE used_at IS NULL AND revoked_at IS NULL;

COMMIT;
