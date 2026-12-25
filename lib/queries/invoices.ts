import "server-only";
import { sql } from "@/lib/db";
import { daysInclusive, todayInMelbourne } from "@/lib/time";
import type { InvoiceLine, InvoiceSettings } from "@/lib/invoice";
import type { PaymentMethod } from "@/lib/payment";

type Row = Record<string, unknown>;
type Actor = { userId: string; userLabel: string };

export async function getInvoiceSettings(): Promise<InvoiceSettings> {
  const [r = {}] = (await sql`
    SELECT registered_name, abn, postal_address, treasurer_name, treasurer_mobile, gst_registered,
           invoice_account_name, invoice_bsb, invoice_account_number, invoice_due_days
    FROM system_settings LIMIT 1
  `) as Row[];
  const s = (k: string) => ((r[k] as string | null) ?? "").trim();
  return {
    registeredName: s("registered_name"), abn: s("abn"), postalAddress: s("postal_address"),
    treasurerName: s("treasurer_name"), treasurerMobile: s("treasurer_mobile"),
    accountName: s("invoice_account_name"), bsb: s("invoice_bsb"), accountNumber: s("invoice_account_number"),
    dueDays: Number(r.invoice_due_days ?? 30),
    gstRegistered: (r.gst_registered as boolean | null) ?? null,
  };
}

export async function saveInvoiceSettings(d: InvoiceSettings): Promise<void> {
  await sql`
    UPDATE system_settings SET
      registered_name = ${d.registeredName || null}::text, abn = ${d.abn || null}::text,
      postal_address = ${d.postalAddress || null}::text,
      treasurer_name = ${d.treasurerName || null}::text, treasurer_mobile = ${d.treasurerMobile || null}::text,
      invoice_account_name = ${d.accountName || null}::text, invoice_bsb = ${d.bsb || null}::text,
      invoice_account_number = ${d.accountNumber || null}::text, invoice_due_days = ${d.dueDays}::int,
      gst_registered = ${d.gstRegistered}::boolean, updated_at = NOW()
  `;
}

/**
 * Brings the drafts up to date: one per organisation, holding every unpaid, unbilled hire that ended
 * before this month (before this quarter for quarterly organisations). Older hires that were entered
 * late, or whose invoice was cancelled, are picked up too, so nothing is missed. Hires that no longer
 * belong (cancelled, paid, moved) are dropped. Safe to run any time; returns the drafts it created.
 */
export async function syncInvoiceDrafts(today: string = todayInMelbourne()): Promise<{ id: string; organisation: string }[]> {
  await sql`
    UPDATE bookings b SET invoice_id = NULL
    FROM invoices i
    WHERE i.id = b.invoice_id AND i.status = 'draft'
      AND (b.status = 'cancelled' OR b.paid_at IS NOT NULL OR b.amount_due <= 0 OR NOT b.is_invoiced_org
           OR b.details_pending OR b.organisation_id IS DISTINCT FROM i.organisation_id
           OR b.end_date >= date_trunc('month', ${today}::date)::date)
  `;
  const created = (await sql`
    WITH due AS (
      SELECT b.id, b.organisation_id
      FROM bookings b JOIN organisations o ON o.id = b.organisation_id
      WHERE b.invoice_id IS NULL AND b.is_invoiced_org AND b.status <> 'cancelled' AND b.paid_at IS NULL
        AND b.amount_due > 0 AND NOT b.details_pending
        AND b.end_date < date_trunc(CASE WHEN o.invoicing_frequency = 'quarterly' THEN 'quarter' ELSE 'month' END, ${today}::date)::date
    ), created AS (
      INSERT INTO invoices (invoice_type, organisation_id, status)
      SELECT DISTINCT 'organisation'::invoice_type, organisation_id, 'draft'::invoice_status FROM due
      ON CONFLICT (organisation_id) WHERE status = 'draft' DO NOTHING
      RETURNING id, organisation_id
    ), target AS (
      SELECT id, organisation_id FROM created
      UNION
      SELECT id, organisation_id FROM invoices WHERE status = 'draft'
    ), claimed AS (
      UPDATE bookings b SET invoice_id = t.id
      FROM due, target t
      WHERE b.id = due.id AND t.organisation_id = due.organisation_id AND b.invoice_id IS NULL
      RETURNING b.id
    )
    SELECT c.id, o.name FROM created c JOIN organisations o ON o.id = c.organisation_id
  `) as Row[];
  await sql`
    DELETE FROM invoices i WHERE i.status = 'draft' AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.invoice_id = i.id)
  `;
  return created.map((r) => ({ id: r.id as string, organisation: r.name as string }));
}

export interface InvoiceDetail {
  id: string;
  status: "draft" | "sent" | "paid";
  number: string | null;
  invoiceDate: string | null;
  dueDate: string | null;
  organisation: string;
  contact: string;
  email: string;
  poNumber: string | null;
  total: number;
  sentAt: string | null;    // null on a sent invoice = the email didn't go
  paidAt: string | null;
  cancelledAt: string | null;
  cancelledReason: string | null;
  emailStatus: string | null;
  lines: (InvoiceLine & { status: string })[];
}

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);

/** Drafts first, then newest invoice first. A draft shows its hires as they are now; a sent one what was sent. */
export async function getInvoices(id: string | null = null): Promise<InvoiceDetail[]> {
  const [heads, lines] = (await Promise.all([
    sql`
      SELECT i.id, i.status::text AS status, i.invoice_number, i.invoice_date::text AS invoice_date, i.due_date::text AS due_date,
             i.total_amount, i.sent_at, i.paid_at, i.cancelled_at, i.cancelled_reason, i.po_number,
             COALESCE(i.bill_to_name, o.name) AS org, COALESCE(i.bill_to_contact, o.authorised_contact) AS contact,
             COALESCE(i.sent_to, o.contact_email) AS email,
             (SELECT e.status FROM email_log e WHERE e.invoice_id = i.id AND e.kind = 'invoice' ORDER BY e.created_at DESC LIMIT 1) AS email_status
      FROM invoices i JOIN organisations o ON o.id = i.organisation_id
      WHERE i.invoice_type = 'organisation' AND (${id}::uuid IS NULL OR i.id = ${id}::uuid)
      ORDER BY (i.status = 'draft') DESC, i.invoice_number DESC, o.name
    `,
    sql`
      SELECT i.id AS invoice_id, b.id AS booking_id, b.reference, b.start_date::text AS start_date, b.end_date::text AS end_date,
             COALESCE(l.booked_by, b.contact_person) AS booked_by, COALESCE(l.destination, b.destination) AS destination,
             l.days, COALESCE(l.rate_per_day, b.rate_per_day) AS rate, COALESCE(l.line_total, b.amount_due) AS total, b.status::text AS status
      FROM invoices i
      LEFT JOIN invoice_line_items l ON l.invoice_id = i.id
      JOIN bookings b ON b.id = l.booking_id OR (i.status = 'draft' AND b.invoice_id = i.id)
      WHERE i.invoice_type = 'organisation' AND (${id}::uuid IS NULL OR i.id = ${id}::uuid)
      ORDER BY b.pickup_at
    `,
  ])) as [Row[], Row[]];
  return heads.map((h) => {
    const own = lines.filter((l) => l.invoice_id === h.id).map((l) => ({
      bookingId: l.booking_id as string, reference: l.reference as string,
      startDate: l.start_date as string, endDate: l.end_date as string,
      bookedBy: l.booked_by as string, destination: l.destination as string,
      days: l.days == null ? daysInclusive(l.start_date as string, l.end_date as string) : Number(l.days),
      ratePerDay: Number(l.rate), total: Number(l.total), status: l.status as string,
    }));
    return {
      id: h.id as string, status: h.status as InvoiceDetail["status"], number: h.invoice_number as string | null,
      invoiceDate: h.invoice_date as string | null, dueDate: h.due_date as string | null,
      organisation: h.org as string, contact: (h.contact as string) ?? "", email: ((h.email as string) ?? "").trim(),
      poNumber: h.po_number as string | null,
      total: h.total_amount == null ? own.reduce((t, l) => t + l.total, 0) : Number(h.total_amount),
      sentAt: iso(h.sent_at), paidAt: iso(h.paid_at), cancelledAt: iso(h.cancelled_at),
      cancelledReason: h.cancelled_reason as string | null, emailStatus: h.email_status as string | null,
      lines: own,
    };
  });
}

export async function getInvoice(id: string): Promise<InvoiceDetail | null> {
  return (await getInvoices(id))[0] ?? null;
}

/**
 * Turns a draft into a numbered invoice and freezes its lines, in one statement. False if it's no
 * longer a draft, or its hires differ from what the admin was looking at (count and total).
 */
export async function finaliseInvoice(
  id: string,
  d: { count: number; total: number; poNumber: string | null; today: string; dueDays: number } & Actor,
): Promise<boolean> {
  const rows = (await sql`
    WITH hires AS (
      SELECT b.*, (b.end_date - b.start_date + 1) AS days FROM bookings b
      WHERE b.invoice_id = ${id}::uuid AND b.status <> 'cancelled' AND b.paid_at IS NULL
    ), sums AS (
      SELECT COUNT(*) AS n, SUM(amount_due) AS total, MIN(start_date) AS first, MAX(end_date) AS last FROM hires
    ), u AS (
      UPDATE invoices i SET
        status = 'sent', invoice_number = 'INV-' || lpad(nextval('org_invoice_seq')::text, 4, '0'),
        invoice_date = ${d.today}::date, due_date = ${d.today}::date + ${d.dueDays}::int,
        period_start = sums.first, period_end = sums.last, total_amount = sums.total,
        bill_to_name = o.name, bill_to_contact = o.authorised_contact, sent_to = btrim(o.contact_email),
        po_number = ${d.poNumber}::text, sent_by_user_id = ${d.userId}::uuid
      FROM sums, organisations o
      WHERE i.id = ${id}::uuid AND i.status = 'draft' AND o.id = i.organisation_id
        AND sums.n = ${d.count}::int AND sums.total = ${d.total}::numeric
      RETURNING i.id, i.invoice_number, i.total_amount
    ), l AS (
      INSERT INTO invoice_line_items (invoice_id, booking_id, booking_reference, booking_dates, destination, days, rate_per_day, line_total, booked_by)
      SELECT u.id, h.id, h.reference, h.start_date::text || ' to ' || h.end_date::text, h.destination, h.days, h.rate_per_day, h.amount_due, h.contact_person
      FROM u, hires h
    ), log AS (
      INSERT INTO audit_log (entity_type, entity_id, action, actor_user_id, actor_label, details)
      SELECT 'invoice', u.id::text, 'sent', ${d.userId}::uuid, ${d.userLabel}, jsonb_build_object('number', u.invoice_number, 'total', u.total_amount)
      FROM u
    )
    SELECT id FROM u
  `) as Row[];
  return rows.length > 0;
}

export async function saveInvoicePdf(id: string, pdf: Uint8Array): Promise<void> {
  await sql`UPDATE invoices SET pdf = decode(${Buffer.from(pdf).toString("base64")}, 'base64') WHERE id = ${id}::uuid AND status <> 'draft'`;
}

export async function getInvoicePdf(id: string): Promise<Buffer | null> {
  const rows = (await sql`SELECT encode(pdf, 'base64') AS pdf FROM invoices WHERE id = ${id}::uuid`) as Row[];
  return rows[0]?.pdf ? Buffer.from(rows[0].pdf as string, "base64") : null;
}

export async function markInvoiceEmailed(id: string): Promise<void> {
  await sql`UPDATE invoices SET sent_at = NOW() WHERE id = ${id}::uuid AND status <> 'draft'`;
}

/** The money arrived: marks the invoice and every hire on it paid, so the dashboard revenue counts them. */
export async function markInvoicePaid(id: string, d: Actor & { method: PaymentMethod }): Promise<boolean> {
  const rows = (await sql`
    WITH u AS (
      UPDATE invoices SET status = 'paid', paid_at = NOW(), payment_method = ${d.method}::text::payment_method
      WHERE id = ${id}::uuid AND status = 'sent' AND cancelled_at IS NULL
      RETURNING id, invoice_number, total_amount
    ), b AS (
      UPDATE bookings SET paid_at = NOW(), payment_method = ${d.method}::text::payment_method, paid_recorded_by_user_id = ${d.userId}::uuid
      FROM u WHERE bookings.invoice_id = u.id AND bookings.paid_at IS NULL
      RETURNING bookings.id
    ), log AS (
      INSERT INTO audit_log (entity_type, entity_id, booking_id, action, actor_user_id, actor_label, details)
      SELECT 'invoice', u.id::text, NULL::uuid, 'paid', ${d.userId}::uuid, ${d.userLabel}, jsonb_build_object('number', u.invoice_number, 'total', u.total_amount) FROM u
      UNION ALL
      SELECT 'booking', b.id::text, b.id, 'paid', ${d.userId}::uuid, ${d.userLabel},
             jsonb_build_object('payment_method', ${d.method}::text, 'invoice', u.invoice_number) FROM b, u
    )
    SELECT id FROM u
  `) as Row[];
  return rows.length > 0;
}

/** Undo of a paid tick made by mistake. */
export async function clearInvoicePaid(id: string, d: Actor): Promise<boolean> {
  const rows = (await sql`
    WITH u AS (
      UPDATE invoices SET status = 'sent', paid_at = NULL, payment_method = NULL
      WHERE id = ${id}::uuid AND status = 'paid'
      RETURNING id, invoice_number
    ), b AS (
      UPDATE bookings SET paid_at = NULL, payment_method = NULL, paid_recorded_by_user_id = NULL
      FROM u WHERE bookings.invoice_id = u.id
      RETURNING bookings.id
    ), log AS (
      INSERT INTO audit_log (entity_type, entity_id, booking_id, action, actor_user_id, actor_label, details)
      SELECT 'invoice', u.id::text, NULL::uuid, 'payment_cleared', ${d.userId}::uuid, ${d.userLabel}, jsonb_build_object('number', u.invoice_number) FROM u
      UNION ALL
      SELECT 'booking', b.id::text, b.id, 'payment_cleared', ${d.userId}::uuid, ${d.userLabel}, jsonb_build_object('invoice', u.invoice_number) FROM b, u
    )
    SELECT id FROM u
  `) as Row[];
  return rows.length > 0;
}

/** Withdraws a sent, unpaid invoice. Its hires are free again, so the next sync drafts a corrected one. */
export async function cancelInvoice(id: string, d: Actor & { reason: string }): Promise<boolean> {
  const rows = (await sql`
    WITH u AS (
      UPDATE invoices SET cancelled_at = NOW(), cancelled_reason = ${d.reason}
      WHERE id = ${id}::uuid AND status = 'sent' AND cancelled_at IS NULL
      RETURNING id, invoice_number
    ), b AS (
      UPDATE bookings SET invoice_id = NULL FROM u WHERE bookings.invoice_id = u.id
    ), log AS (
      INSERT INTO audit_log (entity_type, entity_id, action, actor_user_id, actor_label, details)
      SELECT 'invoice', u.id::text, 'cancelled', ${d.userId}::uuid, ${d.userLabel}, jsonb_build_object('number', u.invoice_number, 'reason', ${d.reason}::text) FROM u
    )
    SELECT id FROM u
  `) as Row[];
  return rows.length > 0;
}

/** The number of the sent or paid invoice a booking is on, if any. Such a booking can't be changed on its own. */
export async function getBookingInvoiceNumber(bookingId: string): Promise<string | null> {
  const rows = (await sql`
    SELECT i.invoice_number FROM bookings b JOIN invoices i ON i.id = b.invoice_id
    WHERE b.id = ${bookingId}::uuid AND i.status <> 'draft'
  `) as Row[];
  return (rows[0]?.invoice_number as string | undefined) ?? null;
}
