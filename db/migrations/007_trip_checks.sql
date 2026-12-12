-- ============================================================
-- Migration 007: hirer check-in and check-out (QR / trip link)
--
--   bookings.km_used  odometer_in - odometer_out (generated)
--   trip_links        hashed trip-link tokens, several per booking
--   trip_checks       one check-in and one check-out per booking
--   trip_photos       five photos per check, stored in Postgres (staff-only)
--
-- The old qr_submissions / incidents tables stay unused.
--
--   npm run db:migrate -- db/migrations/007_trip_checks.sql
--
-- Safe on production: adds one generated column and three tables. No data changes.
-- Single transaction.
-- ============================================================

BEGIN;

-- Hirer check-in / check-out (migration 007). A trip link (emailed at pickup, or made
-- from the QR sticker + booking reference) lets the driver record an odometer reading,
-- five photos and any damage before and after the trip. Check-out closes the booking.
-- Photos are stored here, not in public Blob, so only signed-in staff can see them.

ALTER TABLE bookings
  ADD COLUMN km_used INT GENERATED ALWAYS AS (odometer_in - odometer_out) STORED;

-- Several live links per booking (the emailed one, plus one per QR entry). SHA-256 only.
CREATE TABLE trip_links (
  token_hash   TEXT        PRIMARY KEY,
  booking_id   UUID        NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  via          TEXT        NOT NULL CHECK (via IN ('email', 'qr')),
  expires_at   TIMESTAMPTZ NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_trip_links_booking ON trip_links(booking_id);

CREATE TABLE trip_checks (
  id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id       UUID        NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  kind             TEXT        NOT NULL CHECK (kind IN ('check_in', 'check_out')),
  odometer         INT         CHECK (odometer >= 0),
  fuel_full        BOOLEAN,                 -- check-out only
  bus_cleaned      BOOLEAN,                 -- check-out only
  damage_reported  BOOLEAN     NOT NULL DEFAULT FALSE,
  damage_notes     TEXT,
  source           TEXT        NOT NULL DEFAULT 'hirer' CHECK (source IN ('hirer', 'staff', 'auto')),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (booking_id, kind)
);

-- One photo per booking + check + slot; a retake replaces it. Deleted 90 days after
-- upload unless damage was reported on the booking. Staff damage photos are kept.
CREATE TABLE trip_photos (
  id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id    UUID        NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  -- staff_return: the damage photo from the staff return form (slot 'damage')
  kind          TEXT        NOT NULL CHECK (kind IN ('check_in', 'check_out', 'staff_return')),
  slot          TEXT        NOT NULL CHECK (slot IN ('front', 'back', 'left', 'right', 'dash', 'damage')),
  content_type  TEXT        NOT NULL,
  data          BYTEA       NOT NULL,
  bytes         INT         NOT NULL,
  uploaded_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (booking_id, kind, slot)
);
CREATE INDEX idx_trip_photos_uploaded ON trip_photos(uploaded_at);

COMMIT;
