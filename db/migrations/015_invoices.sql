-- ============================================================
-- Migration 015: monthly invoices for organisations (AJ, 25 Dec 2026)
--
-- The portal drafts one invoice per invoiced organisation; an admin checks it and sends it.
-- The invoices tables from the original spec were never used, so they are reshaped here.
--
--   invoices             a draft has no number or date; both are given when it's sent. What was sent
--                        (who to, the PDF) is kept. cancelled_at set = withdrawn; its number isn't reused.
--   bookings.invoice_id  the draft or live invoice a hire is on. NULL = not billed. One hire can't be
--                        on two invoices; cancelling an invoice frees its hires.
--   email_log.invoice_id so a bounced invoice shows on the Invoices tab
--   system_settings      who the club is for GST, the account to pay into, days to pay
--
--   npm run db:migrate -- db/migrations/015_invoices.sql
--
-- Safe on production before the code ships: only adds columns and loosens constraints. Can run twice.
-- ============================================================

BEGIN;

CREATE SEQUENCE IF NOT EXISTS org_invoice_seq START 1;

ALTER TABLE invoices ALTER COLUMN invoice_number DROP NOT NULL;
ALTER TABLE invoices ALTER COLUMN invoice_date DROP NOT NULL;
ALTER TABLE invoices ALTER COLUMN total_amount DROP NOT NULL;
ALTER TABLE invoices
  ADD COLUMN IF NOT EXISTS due_date          DATE,
  ADD COLUMN IF NOT EXISTS bill_to_name      TEXT,
  ADD COLUMN IF NOT EXISTS bill_to_contact   TEXT,
  ADD COLUMN IF NOT EXISTS sent_to           TEXT,
  ADD COLUMN IF NOT EXISTS po_number         TEXT,
  ADD COLUMN IF NOT EXISTS pdf               BYTEA,
  ADD COLUMN IF NOT EXISTS sent_by_user_id   UUID REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS payment_method    payment_method,
  ADD COLUMN IF NOT EXISTS cancelled_at      TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cancelled_reason  TEXT;

ALTER TABLE invoices DROP CONSTRAINT IF EXISTS invoices_sent_complete;
ALTER TABLE invoices ADD CONSTRAINT invoices_sent_complete CHECK (
  status = 'draft'
  OR (invoice_number IS NOT NULL AND invoice_date IS NOT NULL AND total_amount IS NOT NULL)
);
-- At most one open draft per organisation.
CREATE UNIQUE INDEX IF NOT EXISTS idx_invoices_one_draft ON invoices (organisation_id) WHERE status = 'draft';

ALTER TABLE invoice_line_items ADD COLUMN IF NOT EXISTS booked_by TEXT;

ALTER TABLE bookings ADD COLUMN IF NOT EXISTS invoice_id UUID REFERENCES invoices(id);
CREATE INDEX IF NOT EXISTS idx_bookings_invoice ON bookings (invoice_id) WHERE invoice_id IS NOT NULL;

ALTER TABLE email_log ADD COLUMN IF NOT EXISTS invoice_id UUID REFERENCES invoices(id) ON DELETE SET NULL;

ALTER TABLE system_settings
  ADD COLUMN IF NOT EXISTS gst_registered          BOOLEAN,        -- NULL = not answered yet
  ADD COLUMN IF NOT EXISTS invoice_account_name    TEXT,
  ADD COLUMN IF NOT EXISTS invoice_bsb             TEXT,
  ADD COLUMN IF NOT EXISTS invoice_account_number  TEXT,
  ADD COLUMN IF NOT EXISTS invoice_due_days        INT NOT NULL DEFAULT 30 CHECK (invoice_due_days BETWEEN 1 AND 90);

COMMIT;
