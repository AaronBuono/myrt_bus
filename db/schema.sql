-- ============================================================
-- Alpine Community Bus — Booking Portal
-- Database Schema (fresh install). Existing databases: apply db/migrations/ in order.
-- ============================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- ── Enums ────────────────────────────────────────────────────

CREATE TYPE user_role AS ENUM ('admin', 'lions_staff', 'bus_coordinator', 'waw_staff');
CREATE TYPE booking_category AS ENUM ('a', 'c', 'b');  -- a community (customer code), b standard, c no charge
CREATE TYPE booking_status AS ENUM ('confirmed', 'picked_up', 'returned', 'cancelled');
CREATE TYPE payment_method AS ENUM ('cash', 'card', 'eft');
CREATE TYPE flag_type AS ENUM ('empty_tank', 'late_return', 'returned_dirty', 'damage', 'other');
CREATE TYPE invoicing_frequency AS ENUM ('monthly', 'quarterly');
CREATE TYPE invoice_type AS ENUM ('individual_tax', 'organisation');
CREATE TYPE invoice_status AS ENUM ('draft', 'sent', 'paid');
CREATE TYPE qr_submission_type AS ENUM ('pre_trip', 'post_trip');
CREATE TYPE asset_status AS ENUM ('active', 'retired', 'disposed');
CREATE TYPE acquisition_method AS ENUM ('transfer', 'purchase', 'donation');
CREATE TYPE maintenance_work_type AS ENUM ('service', 'repair', 'tyre', 'cleaning', 'other');
CREATE TYPE fuel_level AS ENUM ('full', 'three_quarter', 'half', 'below_half');
CREATE TYPE cleanliness AS ENUM ('good', 'acceptable', 'dirty');
CREATE TYPE exterior_condition AS ENUM ('no_issues', 'minor_marks', 'damage_found');
CREATE TYPE logbook_status AS ENUM ('yes', 'no', 'incomplete');

CREATE TYPE notification_event AS ENUM (
  'booking_confirmed',
  'keys_collected',
  'qr_pre_trip_submitted',
  'qr_post_trip_submitted',
  'incident_reported',
  'keys_returned',
  'inspection_submitted',
  'flag_added',
  'invoice_generated',
  'public_liability_expiring'
);

-- ── Users ────────────────────────────────────────────────────
-- App-level metadata. Neon Auth / Stack Auth handles credentials.
-- neon_auth_user_id links to neon_auth.users_sync.id

CREATE TABLE users (
  id                  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  neon_auth_user_id   TEXT        UNIQUE,
  display_name        TEXT        NOT NULL,
  email               TEXT        NOT NULL UNIQUE,
  role                user_role   NOT NULL,
  is_active           BOOLEAN     NOT NULL DEFAULT TRUE,
  last_login_at       TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Staff invites: an admin invites an email + role; signing in with that verified email claims it.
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

-- ── Organisations (address book) ─────────────────────────────

CREATE TABLE organisations (
  id                    UUID                 PRIMARY KEY DEFAULT gen_random_uuid(),
  name                  TEXT                 NOT NULL,
  category              booking_category     NOT NULL,
  customer_code         TEXT,                           -- entered on the booking form to get this org's category
  authorised_contact    TEXT                 NOT NULL,
  contact_phone         TEXT                 NOT NULL,
  contact_email         TEXT                 NOT NULL,
  invoicing_frequency   invoicing_frequency,            -- Cat A only; NULL for Cat C
  has_public_liability  BOOLEAN              NOT NULL DEFAULT FALSE,
  insurer_name          TEXT,
  policy_number         TEXT,
  policy_expiry_date    DATE,
  certificate_url       TEXT,                           -- Vercel Blob URL
  notes                 TEXT,
  created_at            TIMESTAMPTZ          NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ          NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX idx_organisations_customer_code ON organisations (UPPER(customer_code)) WHERE customer_code IS NOT NULL;

-- ── Conditions of Use (versioned) ────────────────────────────

CREATE TABLE conditions_of_use (
  id                  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  version             INT         NOT NULL,
  content             TEXT        NOT NULL,
  is_current          BOOLEAN     NOT NULL DEFAULT FALSE,
  created_by_user_id  UUID        REFERENCES users(id),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Only one version can be current
CREATE UNIQUE INDEX idx_conditions_current ON conditions_of_use (is_current) WHERE is_current = TRUE;

-- ── Pricing zones ────────────────────────────────────────────

CREATE TABLE pricing_zones (
  id                  UUID           PRIMARY KEY DEFAULT gen_random_uuid(),
  zone_name           TEXT           NOT NULL,
  examples            TEXT,
  rate_per_day        NUMERIC(10,2),                  -- unused since migration 008 (see rate_a / rate_b)
  rate_a              NUMERIC(10,2)  NOT NULL,        -- Cat A community rate (customer code)
  rate_b              NUMERIC(10,2)  NOT NULL,        -- Cat B standard rate
  display_order       INT            NOT NULL,
  is_active           BOOLEAN        NOT NULL DEFAULT TRUE,  -- FALSE = retired zone, kept for old bookings
  updated_at          TIMESTAMPTZ    NOT NULL DEFAULT NOW(),
  updated_by_user_id  UUID           REFERENCES users(id)
);

CREATE TABLE pricing_history (
  id                    UUID           PRIMARY KEY DEFAULT gen_random_uuid(),
  zone_id               UUID           NOT NULL REFERENCES pricing_zones(id),
  category              TEXT           CHECK (category IN ('a', 'b')),
  old_rate              NUMERIC(10,2)  NOT NULL,
  new_rate              NUMERIC(10,2)  NOT NULL,
  changed_by_user_id    UUID           REFERENCES users(id),
  changed_at            TIMESTAMPTZ    NOT NULL DEFAULT NOW()
);

-- ── Bus keys (migration 012) ─────────────────────────────────
-- One row per physical key. bookings.key_id says which one the hirer was given.

CREATE TABLE bus_keys (
  id                   UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  name                 TEXT        NOT NULL CHECK (length(btrim(name)) > 0),
  notes                TEXT,
  is_active            BOOLEAN     NOT NULL DEFAULT TRUE,   -- FALSE = lost or retired; kept for old bookings
  kept_with            TEXT        CHECK (length(btrim(kept_with)) > 0),  -- who has it when it isn't at WAW; NULL = at WAW
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by_user_id   UUID        REFERENCES users(id)
);
CREATE UNIQUE INDEX bus_keys_name_key ON bus_keys (UPPER(name));

INSERT INTO bus_keys (name) VALUES ('Key 1'), ('Key 2');

-- ── Bookings ─────────────────────────────────────────────────

CREATE TABLE bookings (
  id                          UUID              PRIMARY KEY DEFAULT gen_random_uuid(),
  reference                   TEXT              NOT NULL UNIQUE,  -- ACB-XXXXXX (legacy: BK-YYYY-NNN)
  organisation_id             UUID              REFERENCES organisations(id),
  organisation_name           TEXT,                                -- as typed by the booker; NULL = individual
  booker_name                 TEXT              NOT NULL,          -- display name: organisation, else contact name
  contact_person              TEXT              NOT NULL,
  contact_phone               TEXT              NOT NULL,          -- E.164, e.g. +61412345678
  booker_email                TEXT              NOT NULL,
  contact_address             TEXT,
  category                    booking_category  NOT NULL,
  customer_code               TEXT,                                -- snapshot of the code entered (NULL = none)
  is_invoiced_org             BOOLEAN           NOT NULL DEFAULT FALSE,
  status                      booking_status    NOT NULL DEFAULT 'confirmed',
  zone_id                     UUID              REFERENCES pricing_zones(id),
  zone_name                   TEXT              NOT NULL,          -- snapshot
  rate_per_day                NUMERIC(10,2)     NOT NULL,          -- snapshot at confirmation
  additional_day_rate         NUMERIC(10,2)     NOT NULL,          -- snapshot at confirmation
  start_date                  DATE              NOT NULL,          -- Melbourne-local copy of pickup_at
  end_date                    DATE              NOT NULL,          -- Melbourne-local copy of return_at
  pickup_time                 TIME              NOT NULL,
  dropoff_time                TIME              NOT NULL,
  pickup_at                   TIMESTAMPTZ       NOT NULL,          -- source of truth for the hire period (UTC)
  return_at                   TIMESTAMPTZ       NOT NULL,
  destination                 TEXT              NOT NULL,
  purpose                     TEXT,                                -- no longer collected; kept for historic rows
  passenger_count             INT               CHECK (passenger_count BETWEEN 1 AND 12),  -- ditto
  amount_due                  NUMERIC(10,2)     NOT NULL,
  conditions_version_id       UUID              REFERENCES conditions_of_use(id),
  conditions_accepted_at      TIMESTAMPTZ,                         -- NULL only while details_pending
  manage_token_hash           TEXT              UNIQUE,            -- SHA-256 of the manage-link token
  replaces_booking_id         UUID              REFERENCES bookings(id),
  payment_method              payment_method,
  paid_at                     TIMESTAMPTZ,
  paid_recorded_by_user_id    UUID              REFERENCES users(id),
  -- Pickup (counter)
  keys_collected_at           TIMESTAMPTZ,
  licence_sighted             BOOLEAN,
  key_handed_over             BOOLEAN,
  odometer_out                INT               CHECK (odometer_out >= 0),
  picked_up_by_user_id        UUID              REFERENCES users(id),
  -- Return (counter)
  keys_returned_at            TIMESTAMPTZ,
  odometer_in                 INT               CHECK (odometer_in >= 0),
  fuel_full                   BOOLEAN,
  bus_cleaned                 BOOLEAN,
  damage_notes                TEXT,
  damage_photo_url            TEXT,
  returned_by_user_id         UUID              REFERENCES users(id),
  -- Cancellation
  cancelled_at                TIMESTAMPTZ,
  cancelled_by_user_id        UUID              REFERENCES users(id),
  cancellation_reason         TEXT,
  -- Who made it: the public online, WAW staff on a hirer's behalf, or an admin ('paper' = copied from the paper book, 'admin' = taken directly)
  source                      TEXT              NOT NULL DEFAULT 'online' CHECK (source IN ('online', 'waw', 'paper', 'admin')),
  created_by_user_id          UUID              REFERENCES users(id),
  on_behalf                   BOOLEAN           NOT NULL DEFAULT FALSE,
  -- No smartphone (migration 006): the portal marks the bus out at pickup_at and back at return_at
  no_smartphone               BOOLEAN           NOT NULL DEFAULT FALSE,
  auto_picked_up_at           TIMESTAMPTZ,
  auto_returned_at            TIMESTAMPTZ,
  -- Key pick-up (migration 011): when WAW is closed at pickup_at, when the hirer will collect the key
  key_pickup_at               TIMESTAMPTZ,
  -- Which key the hirer was given (migration 012). NULL = not recorded
  key_id                      UUID              REFERENCES bus_keys(id),
  -- Migration 013: a WAW booking taken with only dates, name and phone. No key until the rest is filled in.
  details_pending             BOOLEAN           NOT NULL DEFAULT FALSE,
  created_at                  TIMESTAMPTZ       NOT NULL DEFAULT NOW(),

  CONSTRAINT bookings_details_complete CHECK (
    (details_pending OR conditions_accepted_at IS NOT NULL)
    AND NOT (details_pending AND status IN ('picked_up', 'returned'))
  ),
  CONSTRAINT bookings_period_valid   CHECK (return_at > pickup_at),
  CONSTRAINT bookings_odometer_order CHECK (odometer_in IS NULL OR odometer_out IS NULL OR odometer_in >= odometer_out),
  -- One bus: no two active bookings may overlap. DEFERRABLE so a date change can
  -- cancel the old row and insert the new one in a single statement.
  CONSTRAINT bookings_no_overlap
    EXCLUDE USING gist (tstzrange(pickup_at, return_at, '[)') WITH &&)
    WHERE (status IN ('confirmed', 'picked_up'))
    DEFERRABLE INITIALLY IMMEDIATE,
  -- A key can only be out with one booking. DEFERRABLE so an admin can swap two bookings' keys.
  CONSTRAINT bookings_key_out_once
    EXCLUDE USING btree (key_id WITH =)
    WHERE (key_id IS NOT NULL AND keys_collected_at IS NOT NULL AND keys_returned_at IS NULL)
    DEFERRABLE INITIALLY IMMEDIATE
);

CREATE INDEX idx_bookings_status       ON bookings(status);
CREATE INDEX idx_bookings_start_date   ON bookings(start_date);
CREATE INDEX idx_bookings_end_date     ON bookings(end_date);
CREATE INDEX idx_bookings_org          ON bookings(organisation_id);
CREATE INDEX idx_bookings_no_smartphone_active
  ON bookings(pickup_at) WHERE no_smartphone AND status IN ('confirmed', 'picked_up');
CREATE INDEX idx_bookings_email        ON bookings(booker_email);
CREATE INDEX idx_bookings_pickup_at    ON bookings(pickup_at);
CREATE INDEX idx_bookings_return_at    ON bookings(return_at);

CREATE TABLE booking_drivers (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id      UUID        NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  position        SMALLINT    NOT NULL DEFAULT 0 CHECK (position BETWEEN 0 AND 3),  -- 0 = main driver, 1–3 additional
  full_name       TEXT        NOT NULL,
  mobile          TEXT        NOT NULL,
  licence_number  TEXT        NOT NULL,
  licence_state   TEXT        CHECK (licence_state IN ('VIC','ACT','NSW','NT','QLD','SA','TAS','WA','NZ')),
  licence_expiry  DATE,                    -- NULL only on paper bookings without one
  home_address    TEXT        NOT NULL,
  age_confirmed   BOOLEAN     NOT NULL DEFAULT FALSE,
  CONSTRAINT booking_drivers_booking_position_key UNIQUE (booking_id, position)
);

-- ── Booker flags ─────────────────────────────────────────────

CREATE TABLE booker_flags (
  id                    UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id       UUID        REFERENCES organisations(id),
  booker_name           TEXT,                           -- for individuals not in address book
  booker_email          TEXT,
  flag_type             flag_type   NOT NULL,
  notes                 TEXT,
  booking_id            UUID        REFERENCES bookings(id),
  created_by_user_id    UUID        REFERENCES users(id),
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_booker_flags_org    ON booker_flags(organisation_id);
CREATE INDEX idx_booker_flags_email  ON booker_flags(booker_email);

-- ── QR submissions ───────────────────────────────────────────

CREATE TABLE qr_submissions (
  id               UUID                 PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id       UUID                 NOT NULL REFERENCES bookings(id),
  submission_type  qr_submission_type   NOT NULL,
  fuel_photo_url   TEXT,
  odometer_photo_url TEXT,
  submitted_at     TIMESTAMPTZ          NOT NULL DEFAULT NOW(),
  UNIQUE (booking_id, submission_type)
);

CREATE INDEX idx_qr_submissions_booking ON qr_submissions(booking_id);

CREATE TABLE incidents (
  id                 UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id         UUID        NOT NULL REFERENCES bookings(id),
  qr_submission_id   UUID        REFERENCES qr_submissions(id),
  description        TEXT        NOT NULL,
  location           TEXT,
  photo_urls         TEXT[]      NOT NULL DEFAULT '{}',
  reported_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ── Return inspections ───────────────────────────────────────

CREATE TABLE return_inspections (
  id                      UUID                PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id              UUID                NOT NULL UNIQUE REFERENCES bookings(id),
  odometer_reading        INT                 NOT NULL,
  fuel_level              fuel_level          NOT NULL,
  tank_full_on_return     BOOLEAN             NOT NULL,
  interior_cleanliness    cleanliness         NOT NULL,
  exterior_condition      exterior_condition  NOT NULL,
  damage_description      TEXT,
  damage_photo_urls       TEXT[]              NOT NULL DEFAULT '{}',
  logbook_completed       logbook_status      NOT NULL,
  other_issues            TEXT,
  inspector_name          TEXT                NOT NULL,
  submitted_by_user_id    UUID                REFERENCES users(id),
  submitted_at            TIMESTAMPTZ         NOT NULL DEFAULT NOW()
);

-- ── Assets (vehicle register) ────────────────────────────────

CREATE TABLE assets (
  id                        UUID                PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_display_id          TEXT                NOT NULL UNIQUE,
  make                      TEXT                NOT NULL,
  model                     TEXT                NOT NULL,
  year                      INT                 NOT NULL,
  body_type                 TEXT,
  colour                    TEXT,
  seating_capacity          INT                 NOT NULL,
  vin                       TEXT,
  engine_number             TEXT,
  registration_number       TEXT,
  registration_expiry       DATE,
  registration_state        TEXT                NOT NULL DEFAULT 'VIC',
  registered_operator       TEXT,
  tac_due_date              DATE,
  insurer_name              TEXT,
  insurance_policy_number   TEXT,
  insurance_policy_expiry   DATE,
  coverage_type             TEXT,
  annual_premium            NUMERIC(10,2),
  date_acquired             DATE,
  acquired_from             TEXT,
  acquisition_method        acquisition_method,
  purchase_price            NUMERIC(10,2),
  current_estimated_value   NUMERIC(10,2),
  status                    asset_status        NOT NULL DEFAULT 'active',
  date_retired              DATE,
  retirement_reason         TEXT,
  notes                     TEXT,
  created_at                TIMESTAMPTZ         NOT NULL DEFAULT NOW(),
  updated_at                TIMESTAMPTZ         NOT NULL DEFAULT NOW()
);

CREATE TABLE maintenance_logs (
  id                      UUID                    PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_id                UUID                    NOT NULL REFERENCES assets(id),
  maintenance_date        DATE                    NOT NULL,
  odometer_reading        INT                     NOT NULL,
  work_type               maintenance_work_type   NOT NULL,
  description             TEXT                    NOT NULL,
  provider                TEXT                    NOT NULL,
  cost                    NUMERIC(10,2),
  next_service_date       DATE,
  next_service_odometer   INT,
  entered_by_name         TEXT                    NOT NULL,
  entered_by_user_id      UUID                    REFERENCES users(id),
  created_at              TIMESTAMPTZ             NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_maintenance_logs_asset ON maintenance_logs(asset_id);

-- ── Invoices ─────────────────────────────────────────────────

CREATE SEQUENCE individual_invoice_seq START 1;
CREATE SEQUENCE org_invoice_seq START 1;

CREATE TABLE invoices (
  id                    UUID            PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_type          invoice_type    NOT NULL,
  invoice_number        TEXT            UNIQUE,          -- given when sent; NULL on a draft
  invoice_date          DATE,
  organisation_id       UUID            REFERENCES organisations(id),
  booking_id            UUID            REFERENCES bookings(id),
  period_start          DATE,
  period_end            DATE,
  total_amount          NUMERIC(10,2),
  status                invoice_status  NOT NULL DEFAULT 'draft',
  sent_at               TIMESTAMPTZ,
  paid_at               TIMESTAMPTZ,
  created_by_user_id    UUID            REFERENCES users(id),
  created_at            TIMESTAMPTZ     NOT NULL DEFAULT NOW(),
  due_date              DATE,
  bill_to_name          TEXT,                            -- snapshots of what was sent
  bill_to_contact       TEXT,
  sent_to               TEXT,
  po_number             TEXT,
  pdf                   BYTEA,
  sent_by_user_id       UUID            REFERENCES users(id),
  payment_method        payment_method,
  cancelled_at          TIMESTAMPTZ,                     -- withdrawn; the number isn't reused
  cancelled_reason      TEXT,
  CONSTRAINT invoices_sent_complete CHECK (
    status = 'draft'
    OR (invoice_number IS NOT NULL AND invoice_date IS NOT NULL AND total_amount IS NOT NULL)
  )
);
-- At most one open draft per organisation.
CREATE UNIQUE INDEX idx_invoices_one_draft ON invoices (organisation_id) WHERE status = 'draft';

CREATE TABLE invoice_line_items (
  id                UUID           PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id        UUID           NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  booking_id        UUID           NOT NULL REFERENCES bookings(id),
  booking_reference TEXT           NOT NULL,
  booking_dates     TEXT           NOT NULL,
  destination       TEXT           NOT NULL,
  days              INT            NOT NULL,
  rate_per_day      NUMERIC(10,2)  NOT NULL,
  line_total        NUMERIC(10,2)  NOT NULL,
  booked_by         TEXT
);

-- The draft or live invoice a hire is on; NULL = not billed (migration 015).
ALTER TABLE bookings ADD COLUMN invoice_id UUID REFERENCES invoices(id);
CREATE INDEX idx_bookings_invoice ON bookings (invoice_id) WHERE invoice_id IS NOT NULL;

-- ── Notifications ────────────────────────────────────────────

CREATE TABLE notifications (
  id          UUID                PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID                NOT NULL REFERENCES users(id),
  event_type  notification_event  NOT NULL,
  message     TEXT                NOT NULL,
  booking_id  UUID                REFERENCES bookings(id),
  is_read     BOOLEAN             NOT NULL DEFAULT FALSE,
  created_at  TIMESTAMPTZ         NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_notifications_user     ON notifications(user_id);
CREATE INDEX idx_notifications_unread   ON notifications(user_id, is_read) WHERE is_read = FALSE;

CREATE TABLE notification_preferences (
  id               UUID                PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          UUID                NOT NULL REFERENCES users(id),
  event_type       notification_event  NOT NULL,
  email_enabled    BOOLEAN             NOT NULL DEFAULT TRUE,
  in_app_enabled   BOOLEAN             NOT NULL DEFAULT TRUE,
  UNIQUE (user_id, event_type)
);

-- ── Bank records & opening hours ─────────────────────────────

CREATE TABLE bank_records (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  bank_name       TEXT        NOT NULL,
  street_address  TEXT        NOT NULL,
  phone           TEXT        NOT NULL,
  bsb             TEXT        NOT NULL,
  account_number  TEXT        NOT NULL,
  is_active       BOOLEAN     NOT NULL DEFAULT FALSE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Only one bank record can be active
CREATE UNIQUE INDEX idx_bank_active ON bank_records (is_active) WHERE is_active = TRUE;

CREATE TABLE opening_hours (
  id              UUID    PRIMARY KEY DEFAULT gen_random_uuid(),
  bank_record_id  UUID    NOT NULL REFERENCES bank_records(id) ON DELETE CASCADE,
  day_of_week     INT     NOT NULL CHECK (day_of_week BETWEEN 0 AND 6), -- 0=Mon 6=Sun
  is_open         BOOLEAN NOT NULL DEFAULT TRUE,
  opening_time    TIME,
  closing_time    TIME,
  UNIQUE (bank_record_id, day_of_week)
);

-- ── System settings (singleton) ──────────────────────────────

CREATE TABLE system_settings (
  id                    UUID           PRIMARY KEY DEFAULT gen_random_uuid(),
  registered_name       TEXT,
  registration_number   TEXT,
  abn                   TEXT,
  postal_address        TEXT,
  treasurer_name        TEXT,
  treasurer_mobile      TEXT,
  email_from_address    TEXT           NOT NULL DEFAULT 'noreply@alpinecommunitybus.com.au',
  email_reply_to        TEXT,
  additional_day_rate   NUMERIC(10,2)  NOT NULL DEFAULT 68.00,
  gst_registered          BOOLEAN,                 -- NULL = not answered yet
  invoice_account_name    TEXT,                    -- where organisations pay invoices
  invoice_bsb             TEXT,
  invoice_account_number  TEXT,
  invoice_due_days        INT          NOT NULL DEFAULT 30 CHECK (invoice_due_days BETWEEN 1 AND 90),
  self_cancel_cutoff_hours INT         NOT NULL DEFAULT 0 CHECK (self_cancel_cutoff_hours >= 0),
  admin_notify_email    TEXT,
  return_earliest       TIME           NOT NULL DEFAULT '06:00',  -- return window (lockbox); pick-up follows opening_hours
  return_latest         TIME           NOT NULL DEFAULT '23:00',
  updated_at            TIMESTAMPTZ    NOT NULL DEFAULT NOW()
);

-- ── Audit log ────────────────────────────────────────────────

CREATE TABLE audit_log (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type     TEXT        NOT NULL,          -- booking, pricing_zone, conditions, organisation, user, settings, bank, opening_hours
  entity_id       TEXT,
  booking_id      UUID        REFERENCES bookings(id) ON DELETE SET NULL,
  action          TEXT        NOT NULL,          -- created, cancelled, dates_changed, picked_up, returned, updated, ...
  actor_user_id   UUID        REFERENCES users(id),
  actor_label     TEXT        NOT NULL,          -- staff display name, or 'Customer' / 'System'
  details         JSONB       NOT NULL DEFAULT '{}'::jsonb,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_audit_log_booking    ON audit_log(booking_id, created_at DESC);
CREATE INDEX idx_audit_log_created_at ON audit_log(created_at DESC);

-- ── Email log (fed by the Resend webhook) ────────────────────

CREATE TABLE email_log (
  id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id       UUID        REFERENCES bookings(id) ON DELETE SET NULL,
  invoice_id       UUID        REFERENCES invoices(id) ON DELETE SET NULL,
  kind             TEXT        NOT NULL,         -- booking_confirmation, booking_cancelled, staff_notice (was admin_cancel_notice), staff_invite
  to_address       TEXT        NOT NULL,
  subject          TEXT        NOT NULL,
  resend_email_id  TEXT        UNIQUE,
  status           TEXT        NOT NULL DEFAULT 'sent',  -- sent, delivered, delivery_delayed, bounced, complained, failed
  error            TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_email_log_booking ON email_log(booking_id);
CREATE INDEX idx_email_log_problem ON email_log(created_at DESC) WHERE status IN ('bounced', 'complained', 'failed');

-- ── Rate limiting (fixed-window counters) ────────────────────

CREATE TABLE rate_limits (
  key           TEXT        NOT NULL,
  window_start  TIMESTAMPTZ NOT NULL,
  count         INT         NOT NULL DEFAULT 0,
  PRIMARY KEY (key, window_start)
);

-- ── Bus details + block-outs (migration 005) ───────────────
-- Bookings and block-outs can't overlap: two triggers, both raising 23P01.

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

-- ── Hirer check-in / check-out (migration 007) ─────────────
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
  slot          TEXT        NOT NULL CHECK (slot IN ('front', 'back', 'left', 'right', 'dash', 'cabin', 'damage')),
  content_type  TEXT        NOT NULL,
  data          BYTEA       NOT NULL,
  bytes         INT         NOT NULL,
  uploaded_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (booking_id, kind, slot)
);
CREATE INDEX idx_trip_photos_uploaded ON trip_photos(uploaded_at);

-- ── Seed data ────────────────────────────────────────────────

INSERT INTO pricing_zones (zone_name, examples, rate_a, rate_b, display_order) VALUES
  ('Local Area',         'Albury-Wodonga, Wangaratta, Yarrawonga, Mulwala, Benalla-Euroa',  70.00,  90.00, 1),
  ('Shepparton / Mansfield', NULL,                                                           90.00, 100.00, 2),
  ('Bendigo / Echuca',   NULL,                                                              110.00, 125.00, 3),
  ('Melbourne and beyond',   'Melbourne, Geelong, Mornington Peninsula, Surf Coast, Phillip Island, Canberra', 150.00, 175.00, 4);

INSERT INTO system_settings (email_from_address, additional_day_rate)
  VALUES ('noreply@alpinecommunitybus.com.au', 68.00);

INSERT INTO bank_records (bank_name, street_address, phone, bsb, account_number, is_active)
  VALUES ('WAW Credit Union', '27 Clyde St, Myrtleford VIC 3737', '', '', '', TRUE);

INSERT INTO opening_hours (bank_record_id, day_of_week, is_open, opening_time, closing_time)
  SELECT id, 0, TRUE,  '09:00'::time, '17:00'::time FROM bank_records WHERE is_active = TRUE UNION ALL
  SELECT id, 1, TRUE,  '09:00'::time, '17:00'::time FROM bank_records WHERE is_active = TRUE UNION ALL
  SELECT id, 2, TRUE,  '09:00'::time, '17:00'::time FROM bank_records WHERE is_active = TRUE UNION ALL
  SELECT id, 3, TRUE,  '09:00'::time, '17:00'::time FROM bank_records WHERE is_active = TRUE UNION ALL
  SELECT id, 4, TRUE,  '09:00'::time, '17:00'::time FROM bank_records WHERE is_active = TRUE UNION ALL
  SELECT id, 5, TRUE,  '09:00'::time, '12:00'::time FROM bank_records WHERE is_active = TRUE UNION ALL
  SELECT id, 6, FALSE, NULL::time, NULL::time     FROM bank_records WHERE is_active = TRUE;

INSERT INTO conditions_of_use (version, content, is_current) VALUES (1,
'1. For community use only — not for commercial or profit-making purposes.
2. Maximum 12 passengers including the driver at all times.
3. Driver must be 21 years of age or older.
4. A full Australian or New Zealand car licence is sufficient for this vehicle.
5. No smoking — prohibited by law in all vehicles.
6. No alcohol — strictly prohibited on board at any time.
7. Seatbelts must be worn by all passengers at all times when the vehicle is in motion.
8. The hirer is responsible for the conduct and behaviour of all passengers during the hire period.
9. The bus must be returned with a full tank of fuel.
10. If fuel is below full on return, the cost of refuelling plus a surcharge will be charged to the hirer.
11. The bus must be returned in a clean condition — a $100 cleaning fee applies if returned dirty.
12. Late returns are charged at $68 per 24-hour period or part thereof beyond the agreed drop-off time.
13. The hirer must submit fuel gauge and odometer photos via the QR code before departure and again on return.
14. Any accident or incident during the hire period must be reported immediately via the QR incident report.
15. The hirer accepts liability for any damage caused to the vehicle during the hire period.
16. To change dates or cancel, use the private link in your confirmation email.
17. Late cancellations and policy breaches are recorded against the hirer''s booking history.
18. Myrtleford Lions Club reserves the right to refuse future bookings based on hire history.',
TRUE);
