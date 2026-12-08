-- ============================================================
-- Migration 005: bus details + block-outs (maintenance, tyres, repairs)
--
--   bus_details    one row: make, model, rego, fleet number, notes, and the most
--                  recent service and tyre change (date + notes). No history.
--   bus_blockouts  whole Melbourne days when the bus can't be hired, with a reason.
--
-- Bookings and block-outs can't overlap, enforced in the database by two triggers,
-- like bookings_no_overlap is for bookings:
--   * a booking (insert, date change, un-cancel) on a blocked-out day fails with
--     SQLSTATE 23P01, the same error as a double booking, so every booking path
--     already reports "those dates are unavailable";
--   * a block-out over an active booking fails with 23P01 too. Cancel or move the
--     booking first, so the hirer is emailed.
-- Both triggers take the same transaction-level advisory lock, so a booking and a
-- block-out made at the same moment can't both get through.
--
-- The PRD's unused `assets` / `maintenance_logs` tables are left alone.
--
--   npm run db:migrate -- db/migrations/005_bus_blockouts.sql
--
-- Safe on production: only adds tables, functions and triggers. No data changes.
-- Single transaction.
-- ============================================================

BEGIN;

CREATE TABLE bus_details (
  id                   SMALLINT    PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  make                 TEXT,
  model                TEXT,
  year                 INT,
  rego                 TEXT,
  fleet_number         TEXT,
  notes                TEXT,
  last_service_date    DATE,
  last_service_notes   TEXT,
  last_tyre_date       DATE,
  last_tyre_notes      TEXT,
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by_user_id   UUID        REFERENCES users(id)
);

INSERT INTO bus_details (id) VALUES (1) ON CONFLICT DO NOTHING;

CREATE TABLE bus_blockouts (
  id                   UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  start_date           DATE        NOT NULL,           -- Melbourne date, whole day
  end_date             DATE        NOT NULL,           -- Melbourne date, inclusive
  reason               TEXT        NOT NULL CHECK (reason IN ('maintenance', 'tyres', 'repair', 'other')),
  notes                TEXT,
  created_by_user_id   UUID        REFERENCES users(id),
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (end_date >= start_date)
);

CREATE INDEX idx_bus_blockouts_end ON bus_blockouts(end_date);

-- [start 00:00, day after end 00:00) in Melbourne, as UTC instants.
CREATE FUNCTION bus_blockout_range(start_date DATE, end_date DATE) RETURNS tstzrange
LANGUAGE sql STABLE AS $$
  SELECT tstzrange(
    (start_date::timestamp AT TIME ZONE 'Australia/Melbourne'),
    ((end_date + 1)::timestamp AT TIME ZONE 'Australia/Melbourne'),
    '[)')
$$;

CREATE FUNCTION bookings_check_blockout() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status NOT IN ('confirmed', 'picked_up') THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.status IN ('confirmed', 'picked_up')
     AND NEW.pickup_at = OLD.pickup_at AND NEW.return_at = OLD.return_at THEN
    RETURN NEW;  -- pickup/return at the counter, edits that don't move the booking
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('bus_availability'));
  IF EXISTS (
    SELECT 1 FROM bus_blockouts bo
    WHERE bus_blockout_range(bo.start_date, bo.end_date) && tstzrange(NEW.pickup_at, NEW.return_at, '[)')
  ) THEN
    RAISE EXCEPTION 'The bus is blocked out on those dates'
      USING ERRCODE = 'exclusion_violation', CONSTRAINT = 'bookings_blockout';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER bookings_blockout_check
  BEFORE INSERT OR UPDATE OF pickup_at, return_at, status ON bookings
  FOR EACH ROW EXECUTE FUNCTION bookings_check_blockout();

CREATE FUNCTION bus_blockouts_check_bookings() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('bus_availability'));
  IF EXISTS (
    SELECT 1 FROM bookings b
    WHERE b.status IN ('confirmed', 'picked_up')
      AND tstzrange(b.pickup_at, b.return_at, '[)') && bus_blockout_range(NEW.start_date, NEW.end_date)
  ) THEN
    RAISE EXCEPTION 'A booking already has the bus on those dates'
      USING ERRCODE = 'exclusion_violation', CONSTRAINT = 'bus_blockouts_booking';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER bus_blockouts_booking_check
  BEFORE INSERT OR UPDATE OF start_date, end_date ON bus_blockouts
  FOR EACH ROW EXECUTE FUNCTION bus_blockouts_check_bookings();

COMMIT;
