-- ============================================================
-- Migration 012: bus keys as assets (AJ, 23 Dec 2026)
--
--   bus_keys         one row per physical key. Admins add, rename and retire them.
--   bookings.key_id  which key the hirer was given. NULL = not recorded (older handovers,
--                    or WAW couldn't tell because the key has no tag yet).
--
-- A key is out from keys_collected_at until keys_returned_at, and bookings_key_out_once stops
-- it being out with two bookings at once. DEFERRABLE so an admin can swap the keys of two
-- bookings in one statement. It raises 23P01; see isKeyConflict() in lib/reference.ts.
--
-- Safe on production before the code ships: only adds a table, a nullable column and a
-- constraint that ignores rows with no key. Safe to run twice.
--
--   npm run db:migrate -- db/migrations/012_bus_keys.sql
-- ============================================================

BEGIN;

CREATE TABLE IF NOT EXISTS bus_keys (
  id                   UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  name                 TEXT        NOT NULL CHECK (length(btrim(name)) > 0),
  notes                TEXT,
  is_active            BOOLEAN     NOT NULL DEFAULT TRUE,   -- FALSE = lost or retired; kept for old bookings
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by_user_id   UUID        REFERENCES users(id)
);
CREATE UNIQUE INDEX IF NOT EXISTS bus_keys_name_key ON bus_keys (UPPER(name));

-- The two keys that exist today. Only into an empty table, so a second run can't bring back a renamed key.
INSERT INTO bus_keys (name)
SELECT v.name FROM (VALUES ('Key 1'), ('Key 2')) v(name)
WHERE NOT EXISTS (SELECT 1 FROM bus_keys);

ALTER TABLE bookings ADD COLUMN IF NOT EXISTS key_id UUID REFERENCES bus_keys(id);

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bookings_key_out_once') THEN
    ALTER TABLE bookings ADD CONSTRAINT bookings_key_out_once
      EXCLUDE USING btree (key_id WITH =)
      WHERE (key_id IS NOT NULL AND keys_collected_at IS NOT NULL AND keys_returned_at IS NULL)
      DEFERRABLE INITIALLY IMMEDIATE;
  END IF;
END $$;

COMMIT;
