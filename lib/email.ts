import "server-only";
import { Resend } from "resend";
import { sql } from "@/lib/db";
import { SITE_NAME, SITE_DOMAIN, SITE_URL, OPERATOR_NAME, BUS_PARKING, RETURN_INSTRUCTION, DEFAULT_HELP_EMAIL, HELP_TEAM, CONTACT_URL } from "@/lib/site";
import type { ContactMessage } from "@/lib/validation/contact";
import type { StaffSource } from "@/lib/validation/booking";
import { fmtIsoDateLong } from "@/lib/time";
import { money as invoiceMoney } from "@/lib/invoice";
import { CATEGORY_LABELS, type Category } from "@/lib/category";

// Lazily initialised so build-time static analysis doesn't fail without env vars.
let _resend: Resend | null = null;
function getResend(): Resend {
  if (!_resend) {
    if (!process.env.RESEND_API_KEY) throw new Error("RESEND_API_KEY environment variable is not set");
    _resend = new Resend(process.env.RESEND_API_KEY);
  }
  return _resend;
}

function fromAddress(): string {
  // The Vercel dashboard keeps quotes and whitespace pasted from .env files; Resend rejects them.
  const from = process.env.EMAIL_FROM?.trim().replace(/^(["'])(.*)\1$/, "$2").trim();
  return from || `${SITE_NAME} <bookings@alpinecommunitybus.com.au>`;
}

// admin_cancel_notice: older rows only (now staff_notice).
export type EmailKind = "booking_confirmation" | "booking_cancelled" | "staff_notice" | "staff_invite" | "trip_link" | "contact_form" | "invoice" | "invoice_drafts";

// ── Templating ──────────────────────────────────────────────

export function esc(s: unknown): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Direction D (13 Dec 2026): cream ground, white rounded card, Lions navy, gold accents, a serif heading
// (Georgia stands in for the site's Source Serif 4, which email clients can't load), Arial text.
// Always the live site: email clients fetch images through their own proxies, which can't
// get past the login on test deployments, so a SITE_URL logo shows broken in test emails.
const LOGO_URL = `https://${SITE_DOMAIN}/logo-lions.png`;
const NAVY = "#002868";
const INK = "#1D1B16";
const INK2 = "#514C42";
const CREAM = "#F7F2E8";
const LINE = "#DDD3C0";
const GOLD_TINT = "#FFF6D6";
const SERIF = "Georgia,'Times New Roman',serif";

function layout(title: string, bodyHtml: string, help: string | null = null): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:${CREAM};font-family:Arial,Helvetica,sans-serif;color:${INK};">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${CREAM};padding:24px 12px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;">
        <tr><td style="padding:0 4px 16px;">
          <table role="presentation" cellpadding="0" cellspacing="0"><tr>
            <td style="padding-right:12px;vertical-align:middle;"><img src="${LOGO_URL}" width="44" height="44" alt="" style="display:block;border:0;"></td>
            <td style="vertical-align:middle;">
              <p style="margin:0;font-size:18px;font-weight:bold;color:${NAVY};">${esc(SITE_NAME)}</p>
              <p style="margin:2px 0 0;font-size:15px;color:${INK2};">${esc(OPERATOR_NAME)}</p>
            </td>
          </tr></table>
        </td></tr>
        <tr><td style="background:#ffffff;border:1px solid ${LINE};border-radius:16px;padding:28px 24px;font-size:17px;line-height:1.55;">
          ${bodyHtml}
        </td></tr>
        <tr><td style="padding:16px 4px;font-size:15px;line-height:1.5;color:${INK2};">
          ${help ? `Questions? <a href="${CONTACT_URL}" style="color:${NAVY};font-weight:bold;">Send ${esc(HELP_TEAM)} a message</a>.<br>` : ""}
          <a href="${SITE_URL}" style="color:${NAVY};">${esc(SITE_URL.replace(/^https?:\/\//, ""))}</a>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
}

const heading1 = (t: string) => `<h1 style="font-family:${SERIF};font-size:28px;line-height:1.15;font-weight:bold;margin:0 0 12px;color:${INK};">${esc(t)}</h1>`;

/** A table-cell button: renders as a solid block in Outlook too. */
function button(href: string, label: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0;"><tr>
    <td style="background:${NAVY};border-radius:12px;"><a href="${esc(href)}" style="display:inline-block;padding:16px 28px;color:#ffffff;text-decoration:none;font-weight:bold;font-size:18px;font-family:Arial,Helvetica,sans-serif;">${esc(label)}</a></td>
  </tr></table>`;
}

/** Label above value: reads on a narrow phone without wrapping dates. */
function detailRows(rows: Array<[string, string]>): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:16px 0;">
    ${rows
      .map(
        ([k, v]) => `<tr><td style="padding:10px 0;border-bottom:1px solid ${LINE};">
          <span style="display:block;font-size:15px;color:${INK2};">${esc(k)}</span>
          <span style="display:block;font-size:17px;font-weight:bold;color:${INK};">${esc(v).replace(/\n/g, "<br>")}</span>
        </td></tr>`,
      )
      .join("")}
  </table>`;
}

const noteBox = (t: string) => `<p style="margin:0;padding:14px 16px;background:${GOLD_TINT};border:1px solid #E9D9A0;border-radius:12px;font-weight:bold;">${esc(t)}</p>`;

function textRows(rows: Array<[string, string]>): string {
  return rows.map(([k, v]) => `${k}: ${v.replace(/\n/g, "\n  ")}`).join("\n");
}

// ── Sending ─────────────────────────────────────────────────

/**
 * Only production emails real people. Anywhere else (laptop, Vercel previews) mail goes
 * to EMAIL_TEST_TO with the real recipient in the subject, or isn't sent at all (null).
 */
export function routeEmail(
  to: string,
  subject: string,
  env: Record<string, string | undefined> = process.env,
): { to: string; subject: string } | null {
  if (env.VERCEL_ENV === "production") return { to, subject };
  const testTo = env.EMAIL_TEST_TO?.trim();
  return testTo ? { to: testTo, subject: `[TEST for ${to}] ${subject}` } : null;
}

/**
 * The help address hirers are told to email, and where Reply goes (bookings@ has no inbox):
 * Settings → "Hirer contact & reply email", else the HELP_EMAIL env var.
 */
export function helpAddress(setting: string | null | undefined, env: Record<string, string | undefined> = process.env): string {
  return setting?.trim() || env.HELP_EMAIL?.trim() || DEFAULT_HELP_EMAIL;
}

async function settingsReplyTo(): Promise<string | null> {
  try {
    const rows = (await sql`SELECT email_reply_to FROM system_settings LIMIT 1`) as Record<string, unknown>[];
    return helpAddress(rows[0]?.email_reply_to as string | null);
  } catch {
    return helpAddress(null);
  }
}

export type EmailAttachment = { filename: string; content: Buffer };

/**
 * Sends one email and records it in email_log. The Resend webhook later updates the
 * row's status (delivered / bounced / complained / failed) by resend_email_id.
 * Throws if Resend rejects the send, after logging the failure.
 */
export async function sendEmail(opts: {
  kind: EmailKind;
  to: string;
  subject: string;
  html: string;
  text: string;
  bookingId?: string | null;
  invoiceId?: string | null;
  replyTo?: string | null;
  attachments?: EmailAttachment[];
}): Promise<void> {
  let resendId: string | null = null;
  let error: string | null = null;
  const route = routeEmail(opts.to, opts.subject);
  if (!route) {
    console.log(`[email not sent: test environment, set EMAIL_TEST_TO] ${opts.kind} to ${opts.to}: ${opts.subject}`);
    error = "Not sent: test environment (set EMAIL_TEST_TO to receive it)";
  } else {
    if (route.to !== opts.to) console.log(`[email redirected to EMAIL_TEST_TO] ${opts.kind} for ${opts.to}: ${opts.subject}`);
    const replyTo = opts.replyTo ?? (await settingsReplyTo());
    try {
      const res = await getResend().emails.send({
        from: fromAddress(),
        to: route.to,
        subject: route.subject,
        html: opts.html,
        text: opts.text,
        ...(replyTo ? { replyTo } : {}),
        ...(opts.attachments?.length ? { attachments: opts.attachments } : {}),
      });
      if (res.error) error = `${res.error.name}: ${res.error.message}`;
      resendId = res.data?.id ?? null;
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    }
  }

  try {
    await sql`
      INSERT INTO email_log (booking_id, invoice_id, kind, to_address, subject, resend_email_id, status, error)
      VALUES (${opts.bookingId ?? null}::uuid, ${opts.invoiceId ?? null}::uuid, ${opts.kind}, ${opts.to}, ${opts.subject},
              ${resendId}, ${error ? "failed" : "sent"}, ${error})
    `;
  } catch (logErr) {
    console.error("email_log insert failed:", logErr);
  }

  // A deliberately skipped test-environment send isn't an error for the caller.
  if (error && route) throw new Error(`Email "${opts.subject}" to ${opts.to} failed: ${error}`);
}

// ── Booking emails ──────────────────────────────────────────

export interface BookingEmailDriver {
  name: string;
  mobile: string;          // display format, e.g. "0412 345 678"
  address: string | null;  // null when the email may reach someone who shouldn't see it
  licence: string;         // masked, e.g. "VIC licence ending 789"
  licenceExpiry: string;   // "Mon 3 Mar 2033"
}

export interface BookingEmailData {
  bookingId: string;
  reference: string;
  contactName: string;
  contactMobile: string;
  contactEmail: string;
  contactAddress: string | null;  // null for legacy rows, or when hidden (as for driver addresses)
  organisation: string | null;
  drivers: BookingEmailDriver[];  // main driver first
  pickupText: string;   // "Sat 3 Oct 2026, 10:00 am"
  keyText?: string | null;  // "Fri 2 Oct, 9:00 am to 5:00 pm" when WAW is closed at the pick-up time
  returnText: string;
  hireDays: number;
  destination: string;
  zoneName: string;
  ratePerDay: number;
  amountDue: number;
  category: Category;
  customerCode: string | null;
  isInvoicedOrg: boolean;
  source: "online" | StaffSource;
  /** WAW booking with details still to be filled in at WAW before the key is handed over. */
  detailsPending?: boolean;
  amountUnknown?: boolean;  // pending, and no destination zone yet: amountDue is a placeholder
  replacesReference?: string | null;  // set on a booking that replaced another (date change)
  pickupLocation: { name: string; address: string; phone: string; hoursText: string } | null;
  conditions: { version: number; content: string; acceptedText: string } | null;
  replyTo: string | null;
}

const money = (n: number) => `$${n.toFixed(2)}`;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

const COST_TO_COME = "Worked out when you pick up the key";

function paymentLine(d: BookingEmailData): string {
  if (d.detailsPending) {
    return `We still need a few details before you can have the key: the driver's name, address and licence, where you're going, and your OK to the conditions of use. WAW staff will fill them in with you. Please bring the driver's licence${d.amountUnknown || d.category === "c" || d.isInvoicedOrg ? "" : ` and payment of ${money(d.amountDue)}`}.`;
  }
  if (d.category === "c") return "No payment required.";
  if (d.isInvoicedOrg) return "Your organisation will be invoiced. No payment is needed at pickup.";
  return `Amount due at pickup: ${money(d.amountDue)}. Please bring this email and the driver's licence.`;
}

function costText(d: BookingEmailData): string {
  if (d.category === "c") return "No charge";
  if (d.amountUnknown) return COST_TO_COME;
  // Legacy rows may not follow rate x days: then show the total only.
  const breakdown =
    Math.abs(d.ratePerDay * d.hireDays - d.amountDue) < 0.005 ? `\n${money(d.ratePerDay)} a day x ${plural(d.hireDays, "day")}` : "";
  return `${money(d.amountDue)}${breakdown}`;
}

type Rows = Array<[string, string]>;

const HIRER_RATE_LABELS: Record<Category, string> = { a: "Community rate", b: "Standard rate", c: "No charge" };

/** "Community rate (customer code AH01)": which price list applied, for the hirer and for invoicing. */
export function rateText(d: Pick<BookingEmailData, "category" | "customerCode">, staff = false): string {
  const label = staff ? CATEGORY_LABELS[d.category] : HIRER_RATE_LABELS[d.category];
  return d.customerCode ? `${label} (customer code ${d.customerCode})` : label;
}

function tripRows(d: BookingEmailData): Rows {
  return [
    ["Reference", d.reference],
    ...(d.keyText ? [["Get the key", d.keyText] as [string, string]] : []),
    ["Pick up", d.pickupText],
    ["Drop off", d.returnText],
    ["Hire length", plural(d.hireDays, "day")],
    ["Destination", d.destination],
    ["Area", d.zoneName],
    ["Rate", rateText(d)],
    ["Cost", costText(d)],
  ];
}

function hirerRows(d: BookingEmailData): Rows {
  const rows: Rows = [];
  if (d.organisation) rows.push(["Organisation", d.organisation]);
  rows.push(["Contact", d.contactName], ["Mobile", d.contactMobile], ["Email", d.contactEmail]);
  if (d.contactAddress) rows.push(["Address", d.contactAddress]);
  if (d.source === "paper") rows.push(["Booked by", "Your paper booking, entered by our staff"]);
  else if (d.source !== "online") rows.push(["Booked by", "Alpine Community Bus staff, on your behalf"]);
  return rows;
}

function driverTitle(i: number, count: number): string {
  if (i === 0) return count > 1 ? "Main driver" : "Driver";
  return count > 2 ? `Additional driver ${i}` : "Additional driver";
}

function driverRows(dr: BookingEmailDriver): Rows {
  const rows: Rows = [["Name", dr.name], ["Mobile", dr.mobile]];
  if (dr.address) rows.push(["Address", dr.address]);
  rows.push(["Licence", dr.licence], ["Licence expires", dr.licenceExpiry]);
  return rows;
}

const h2 = (t: string) => `<h2 style="font-family:${SERIF};font-size:21px;font-weight:bold;margin:28px 0 0;color:${INK};">${esc(t)}</h2>`;

function locationBlock(d: BookingEmailData): { html: string; text: string } {
  const loc = d.pickupLocation;
  if (!loc) return { html: "", text: "" };
  // No phone number: email is the only contact (AJ, 12 Dec). Hours one group per line, no dashes.
  const lines = [loc.name, loc.address, ...(loc.hoursText ? ["Open:", ...loc.hoursText.split("; ")] : [])];
  const bus = [`${BUS_PARKING.name}, ${BUS_PARKING.address}`];
  return {
    html: `${h2("Where to pick up the key")}
      <p style="margin:8px 0 0;">${lines.map(esc).join("<br>")}</p>
      ${h2("Where the bus is")}
      <p style="margin:8px 0 0;">${esc(bus[0])}<br>${esc(RETURN_INSTRUCTION)}</p>`,
    text: `WHERE TO PICK UP THE KEY\n${lines.join("\n")}\n\nWHERE THE BUS IS\n${bus[0]}\n${RETURN_INSTRUCTION}`,
  };
}

/** The short version for the email body: what the hirer needs on the day. */
function pickupRows(d: BookingEmailData): Rows {
  return [
    ["Reference", d.reference],
    ...(d.keyText ? [["Get the key", `${d.keyText} (WAW is closed at your pick-up time)`] as [string, string]] : []),
    ["Pick up", d.pickupText],
    ["Drop off", d.returnText],
    ["Destination", d.destination],
    ["Cost", d.category === "c" ? "No charge" : d.amountUnknown ? COST_TO_COME : money(d.amountDue)],
  ];
}

function driverGroups(d: BookingEmailData) {
  return d.drivers.map((dr, i) => ({ title: driverTitle(i, d.drivers.length), rows: driverRows(dr) }));
}

export function bookingPdfFilename(reference: string): string {
  return `Alpine-Community-Bus-booking-${reference.replace(/[^A-Za-z0-9-]/g, "")}.pdf`;
}

/**
 * The full booking (every form field + conditions) as a PDF, attached to the hirer's confirmation
 * and to staff notices. `cancelled` marks it as no longer active (for cancellation notices).
 */
export async function bookingPdf(d: BookingEmailData, opts: { cancelled?: boolean } = {}): Promise<Uint8Array> {
  const { renderBookingPdf } = await import("@/lib/booking-pdf");
  return renderBookingPdf(d, { trip: tripRows(d), hirer: hirerRows(d), drivers: driverGroups(d), paymentLine: paymentLine(d) }, opts);
}

/** The booking PDF as an attachment list: empty if rendering fails, so the email still goes. */
export async function bookingPdfAttachments(d: BookingEmailData, opts: { cancelled?: boolean } = {}): Promise<EmailAttachment[]> {
  try {
    return [{ filename: bookingPdfFilename(d.reference), content: Buffer.from(await bookingPdf(d, opts)) }];
  } catch (err) {
    console.error("Booking PDF failed:", err);
    return [];
  }
}

/** Builds the confirmation email without sending it (used by the sender, the tests and tests/email-preview.ts). */
export function renderBookingConfirmation(
  d: BookingEmailData,
  manageUrl: string,
  opts: { isChange?: boolean; isCompleted?: boolean; hasPdf?: boolean } = {},
): { subject: string; html: string; text: string } {
  const heading = opts.isChange ? "Your new dates are booked" : opts.isCompleted ? "Your booking details are complete" : "You're booked";
  const intro = opts.isChange
    ? "Your new dates are confirmed. This email replaces your previous confirmation: the old reference and link no longer work."
    : opts.isCompleted
      ? "WAW staff have filled in the rest of your booking. Your reference is the same, but this email replaces your earlier confirmation and its link."
    : d.source === "paper"
      ? "We've moved your paper booking into our new online booking system. Keep this email; you'll need the reference when you pick up the key."
      : "Thanks for booking the Alpine Community Bus. Keep this email; you'll need the reference when you pick up the key.";
  const attached = opts.hasPdf === false
    ? ""
    : d.detailsPending
      ? "Your booking so far is in the attached PDF."
    : "Your full booking details, drivers and the conditions you agreed to are in the attached PDF.";
  const help = d.replyTo ? `Questions about your booking? Send ${HELP_TEAM} a message: ${CONTACT_URL}` : "";
  const loc = locationBlock(d);

  const html = layout(
    `${heading}: ${d.reference}`,
    `${heading1(heading)}
     <p style="margin:0 0 8px;">Hi ${esc(d.contactName)},</p>
     <p style="margin:0;">${esc(intro)}</p>
     ${detailRows(pickupRows(d))}
     ${noteBox(paymentLine(d))}
     ${loc.html}
     ${h2("Need to change or cancel?")}
     <p style="margin:8px 0 0;">Use your private link below. Please don't share it: anyone with it can change this booking.</p>
     ${button(manageUrl, "Change or cancel my booking")}
     ${attached ? `<p style="margin:0;font-size:16px;color:${INK2};">${esc(attached)}</p>` : ""}`,
    d.replyTo,
  );

  const text = [
    heading.toUpperCase(),
    "",
    `Hi ${d.contactName},`,
    intro,
    "",
    textRows(pickupRows(d)),
    "",
    paymentLine(d),
    "",
    loc.text,
    "",
    "NEED TO CHANGE OR CANCEL?",
    `Use your private link (don't share it): ${manageUrl}`,
    "",
    attached,
    help,
  ].filter((l, i, a) => l !== "" || a[i - 1] !== "").join("\n");

  return { subject: `${opts.isChange ? "Booking changed" : "Booking confirmed"}: ${d.reference}`, html, text };
}

export async function sendBookingConfirmation(d: BookingEmailData, manageUrl: string, opts: { isChange?: boolean; isCompleted?: boolean } = {}) {
  // A PDF failure shouldn't stop the confirmation: send without it rather than not at all.
  const attachments = await bookingPdfAttachments(d);
  const { subject, html, text } = renderBookingConfirmation(d, manageUrl, { ...opts, hasPdf: attachments.length > 0 });
  await sendEmail({
    kind: "booking_confirmation",
    to: d.contactEmail,
    subject,
    html,
    text,
    bookingId: d.bookingId,
    replyTo: d.replyTo,
    attachments,
  });
}

/** Built without sending, for tests and previews. */
export function renderBookingCancelled(d: BookingEmailData, by: "customer" | "staff"): { subject: string; html: string; text: string } {
  const intro =
    by === "customer"
      ? "As requested, your booking has been cancelled."
      : "Your booking has been cancelled by the Alpine Community Bus team. If you weren't expecting this, please get in touch.";
  const rows: Array<[string, string]> = [
    ["Reference", d.reference],
    ["Was picking up", d.pickupText],
    ["Was dropping off", d.returnText],
  ];
  const help = d.replyTo ? `Questions? Send ${HELP_TEAM} a message: ${CONTACT_URL}` : "";
  const html = layout(
    `Booking cancelled: ${d.reference}`,
    `${heading1("Booking cancelled")}
     <p style="margin:0 0 8px;">Hi ${esc(d.contactName)},</p>
     <p style="margin:0;">${esc(intro)}</p>
     ${detailRows(rows)}
     <p style="margin:0;">The bus is now free for others on these dates. You're welcome to book again any time.</p>
     ${button(`${SITE_URL}/book`, "Make a new booking")}`,
    d.replyTo,
  );
  const text = [`BOOKING CANCELLED`, "", `Hi ${d.contactName},`, intro, "", textRows(rows), "", `Make a new booking: ${SITE_URL}/book`, help].filter(Boolean).join("\n");
  return { subject: `Booking cancelled: ${d.reference}`, html, text };
}

export async function sendBookingCancelled(d: BookingEmailData, by: "customer" | "staff") {
  const { subject, html, text } = renderBookingCancelled(d, by);
  await sendEmail({
    kind: "booking_cancelled",
    to: d.contactEmail,
    subject,
    html,
    text,
    bookingId: d.bookingId,
    replyTo: d.replyTo,
  });
}

// ── Trip link (sent when WAW hands over the key, and again after the pick-up photos) ──

/** "Can't find this email at the bus?" line, shared by both trip emails. */
function qrFallback(reference: string): { html: string; text: string } {
  const lead = "Can't open this email at the bus? Scan the QR code sticker inside the bus, then type your booking reference";
  return {
    html: `<p style="margin:0;font-size:16px;color:${INK2};">${esc(lead)} <strong style="color:${INK};white-space:nowrap;">${esc(reference)}</strong>.</p>`,
    text: `${lead} ${reference}.`,
  };
}

/** "You have the keys: pick up the bus before you drive." Built without sending, for tests and previews. */
export function renderTripLink(d: BookingEmailData, tripUrl: string): { subject: string; html: string; text: string } {
  const subject = `Pick up the bus before you drive: ${d.reference}`;
  const steps = [
    "At the bus, open the link below on your phone.",
    "Type the odometer reading and take 6 photos: front, back, left side, right side, the dashboard and inside the bus.",
    `When you drop the bus off, open the same link again and do the same. ${RETURN_INSTRUCTION}`,
  ];
  const note = "Your photos are the record of the bus's condition and fuel when you picked it up and when you dropped it off. Please photograph the bus, not people.";
  const help = d.replyTo ? `Problem with the pick-up? Send ${HELP_TEAM} a message: ${CONTACT_URL}` : "";
  const qr = qrFallback(d.reference);
  const html = layout(
    subject,
    `${heading1("You have the keys")}
     <p style="margin:0 0 8px;">Hi ${esc(d.contactName)},</p>
     <p style="margin:0;">Before you drive off, please record the pick-up. It takes about 3 minutes.</p>
     <ol style="margin:12px 0;padding-left:22px;">${steps.map((s) => `<li style="margin:6px 0;">${esc(s)}</li>`).join("")}</ol>
     ${button(tripUrl, "Pick up the bus")}
     <p style="margin:0 0 10px;font-size:16px;color:${INK2};">${esc(note)}</p>
     ${qr.html}`,
    d.replyTo,
  );
  const text = [
    "YOU HAVE THE KEYS",
    "",
    `Hi ${d.contactName},`,
    "Before you drive off, please record the pick-up. It takes about 3 minutes.",
    "",
    ...steps.map((s, i) => `${i + 1}. ${s}`),
    "",
    `Pick up the bus: ${tripUrl}`,
    "",
    note,
    qr.text,
    help,
  ].filter((l, i, a) => l !== "" || a[i - 1] !== "").join("\n");
  return { subject, html, text };
}

export async function sendTripLink(d: BookingEmailData, tripUrl: string) {
  const { subject, html, text } = renderTripLink(d, tripUrl);
  await sendEmail({ kind: "trip_link", to: d.contactEmail, subject, html, text, bookingId: d.bookingId, replyTo: d.replyTo });
}

/** After the pick-up photos: the link to use when they drop the bus off (in case they closed the page). */
export function renderDropOffLink(d: BookingEmailData, tripUrl: string): { subject: string; html: string; text: string } {
  const subject = `Drop-off link for your trip: ${d.reference}`;
  const steps = [
    "Park the bus and open the link below on your phone.",
    "Type the odometer reading and take the same 6 photos.",
    "Tell us if the fuel tank is full and the bus is clean inside.",
    `Lock the bus. ${RETURN_INSTRUCTION}`,
  ];
  const help = d.replyTo ? `Problem with the drop-off? Send ${HELP_TEAM} a message: ${CONTACT_URL}` : "";
  const qr = qrFallback(d.reference);
  const html = layout(
    subject,
    `${heading1("Thanks, your pick-up is recorded")}
     <p style="margin:0 0 8px;">Hi ${esc(d.contactName)},</p>
     <p style="margin:0;">Keep this email. When you bring the bus back by <strong>${esc(d.returnText)}</strong>, use this link to record the drop-off.</p>
     <ol style="margin:12px 0;padding-left:22px;">${steps.map((s) => `<li style="margin:6px 0;">${esc(s)}</li>`).join("")}</ol>
     ${button(tripUrl, "Drop off the bus")}
     ${qr.html}`,
    d.replyTo,
  );
  const text = [
    "THANKS, YOUR PICK-UP IS RECORDED",
    "",
    `Hi ${d.contactName},`,
    `Keep this email. When you bring the bus back by ${d.returnText}, use this link to record the drop-off.`,
    "",
    ...steps.map((s, i) => `${i + 1}. ${s}`),
    "",
    `Drop off the bus: ${tripUrl}`,
    "",
    qr.text,
    help,
  ].filter((l, i, a) => l !== "" || a[i - 1] !== "").join("\n");
  return { subject, html, text };
}

export async function sendDropOffLink(d: BookingEmailData, tripUrl: string) {
  const { subject, html, text } = renderDropOffLink(d, tripUrl);
  await sendEmail({ kind: "trip_link", to: d.contactEmail, subject, html, text, bookingId: d.bookingId, replyTo: d.replyTo });
}

// ── Staff notices (shared inbox) ────────────────────────────

export type StaffNoticeEvent =
  | { type: "new" }
  /** The rest of a WAW booking taken with only the basics (details_pending) was filled in. */
  | { type: "details_completed"; by: string }
  | { type: "changed"; by: "customer" | "staff" }
  | { type: "cancelled"; by: "customer" | "staff" }
  | { type: "bounced"; to: string; error: string | null }
  | { type: "damage"; at: "check_in" | "check_out"; notes: string | null; odometer: number; photoCount: number }
  /** Bus out: keys handed over at WAW (`by` = staff name), or marked out by the portal (no smartphone). */
  | { type: "picked_up"; by: string | null; auto?: boolean }
  /** The hirer recorded their pick-up (odometer + photos) at the bus. */
  | { type: "hirer_picked_up"; odometer: number; damageReported: boolean }
  /** Bus back: how it was recorded, with the readings when known. */
  | { type: "dropped_off"; how: "hirer" | "staff" | "keys_back" | "auto"; by: string | null; odometerIn: number | null; kmUsed: number | null; fuelFull: boolean | null; busCleaned: boolean | null };

export const SOURCE_LABELS: Record<BookingEmailData["source"], string> = {
  online: "Online (public)",
  waw: "WAW counter",
  paper: "Paper booking (entered by admin)",
  admin: "Taken by admin",
};

/**
 * Short notice for staff: what happened, the key facts and a link to the booking in admin.
 * The full booking PDF goes with it as an attachment (hasPdf says whether it made it).
 */
export function renderStaffNotice(
  d: BookingEmailData,
  e: StaffNoticeEvent,
  adminUrl: string,
  opts: { hasPdf?: boolean } = {},
): { subject: string; html: string; text: string } {
  const when = `${d.pickupText} to ${d.returnText}`;
  const { subject, heading, note } = (() => {
    switch (e.type) {
      case "new":
        return { subject: `New booking ${d.reference}: ${d.pickupText}`, heading: "New booking", note: d.detailsPending ? "WAW took this with only the basics. The driver, licence and conditions are filled in before the key is handed over." : "" };
      case "details_completed":
        return { subject: `Details filled in ${d.reference}: ${d.pickupText}`, heading: "Booking details filled in", note: `${e.by} filled in the rest of this booking. The key can now be handed over.` };
      case "changed":
        return {
          subject: `Dates changed ${d.reference}: ${d.pickupText}`,
          heading: e.by === "customer" ? "Hirer changed their dates" : "Dates changed by staff",
          note: `${e.by === "customer" ? "Changed online using the manage link." : "Changed in admin; the hirer has been emailed."}${d.replacesReference ? ` This replaces ${d.replacesReference}, which is now cancelled.` : ""}`,
        };
      case "cancelled":
        return e.by === "customer"
          ? { subject: `Cancelled by hirer ${d.reference}`, heading: "Hirer cancelled their booking", note: "Cancelled online using the manage link. If a payment was taken, process any refund manually." }
          : { subject: `Cancelled by staff ${d.reference}`, heading: "Booking cancelled by staff", note: "The hirer has been emailed." };
      case "bounced":
        return {
          subject: `Confirmation not delivered ${d.reference}`,
          heading: "The hirer didn't get their confirmation",
          note: `The confirmation email to ${e.to} bounced${e.error ? ` (${e.error})` : ""}. Please phone the hirer to check their email address, then resend the confirmation from admin.`,
        };
      case "damage": {
        const at = e.at === "check_in" ? "pick-up (before the trip)" : "drop-off (after the trip)";
        return {
          subject: `Damage reported ${d.reference} at ${e.at === "check_in" ? "pick-up" : "drop-off"}`,
          heading: `Damage reported at ${at}`,
          note: `The hirer said: "${e.notes || "(no description)"}". Odometer ${e.odometer} km. ${e.photoCount ? `Their ${e.photoCount} photos are attached.` : "No photos were attached."}${e.at === "check_in" ? " This may be damage from the previous hire: compare with the previous booking's drop-off photos." : ""}`,
        };
      }
      case "picked_up":
        return e.auto
          ? {
              subject: `Picked up (automatic) ${d.reference}: ${d.contactName}`,
              heading: "Bus marked out automatically",
              note: "Marked out at the booked pick-up time (no smartphone, so no pick-up photos).",
            }
          : {
              subject: `Keys handed over ${d.reference}: ${d.contactName}`,
              heading: "Keys handed over at WAW",
              note: `WAW${e.by ? ` (${e.by})` : ""} gave the hirer the key. The hirer has been sent the pick-up link; a "Picked up" email follows when they record it at the bus.`,
            };
      case "hirer_picked_up":
        return {
          subject: `Picked up ${d.reference}: ${d.contactName}`,
          heading: "Bus picked up by the hirer",
          note: `The hirer recorded the pick-up at the bus with photos. Odometer ${e.odometer.toLocaleString("en-AU")} km.${e.damageReported ? " They reported damage: see the separate damage email." : ""}`,
        };
      case "dropped_off": {
        const how = {
          hirer: "The hirer recorded the drop-off with photos.",
          staff: `Drop-off recorded by staff${e.by ? ` (${e.by})` : ""}.`,
          keys_back: `Keys ticked back${e.by ? ` by ${e.by}` : ""} before the hirer recorded a drop-off, so there are no drop-off photos.`,
          auto: "Marked back automatically at the booked drop-off time (no smartphone, so no drop-off photos).",
        }[e.how];
        const yn = (v: boolean | null, yes: string, no: string) => (v === null ? null : v ? yes : no);
        const facts = [
          e.odometerIn !== null ? `Odometer ${e.odometerIn.toLocaleString("en-AU")} km` : null,
          e.kmUsed !== null ? `${e.kmUsed.toLocaleString("en-AU")} km driven` : null,
          yn(e.fuelFull, "fuel full", "fuel NOT full"),
          yn(e.busCleaned, "clean inside", "NOT clean inside"),
        ].filter(Boolean).join(", ");
        return {
          subject: `Dropped off ${d.reference}: ${d.contactName}`,
          heading: "Bus dropped off",
          note: `${how}${facts ? ` ${facts}.` : ""}${e.how === "hirer" || e.how === "auto" ? " WAW still need to tick the keys back once they're back through the key slot." : ""}`,
        };
      }
    }
  })();
  const rows: Rows = [
    ["Reference", d.reference],
    ["Hirer", d.organisation ? `${d.organisation} (${d.contactName})` : d.contactName],
    ["Mobile", d.contactMobile],
    ["Email", d.contactEmail],
    ["When", when],
    ["Destination", d.destination],
    ["Category", rateText(d, true)],
    ["Cost", d.category === "c" ? "No charge" : d.amountUnknown ? "To be confirmed" : `${money(d.amountDue)}${d.isInvoicedOrg ? " (invoiced)" : ""}`],
    ["Booked via", SOURCE_LABELS[d.source]],
  ];
  const pdfNote = d.detailsPending ? "The booking so far is in the attached PDF." : STAFF_PDF_NOTE;
  const html = layout(
    subject,
    `${heading1(heading)}
     ${note ? `<p style="margin:0;">${esc(note)}</p>` : ""}
     ${detailRows(rows)}
     ${button(adminUrl, "Open in admin")}
     ${opts.hasPdf ? `<p style="margin:0;font-size:15px;">${esc(pdfNote)}</p>` : ""}`,
  );
  const text = [heading.toUpperCase(), note, "", textRows(rows), "", `Open in admin: ${adminUrl}`, ...(opts.hasPdf ? ["", pdfNote] : [])]
    .filter((l, i) => l !== "" || i > 1)
    .join("\n");
  return { subject, html, text };
}

const STAFF_PDF_NOTE = "The full booking (every form detail, drivers and the conditions agreed to) is in the attached PDF.";

/** The PDF for a notice: the booking as it now stands, marked cancelled for a cancellation. */
export async function staffNoticeAttachments(d: BookingEmailData, e: StaffNoticeEvent): Promise<EmailAttachment[]> {
  // Pick-up and drop-off pings stay short: the booking hasn't changed since the last PDF.
  if (e.type === "picked_up" || e.type === "hirer_picked_up" || e.type === "dropped_off") return [];
  return bookingPdfAttachments(d, { cancelled: e.type === "cancelled" });
}

export async function sendStaffNotice(
  to: string,
  d: BookingEmailData,
  e: StaffNoticeEvent,
  adminUrl: string,
  attachments: EmailAttachment[] = [],
) {
  const { subject, html, text } = renderStaffNotice(d, e, adminUrl, { hasPdf: attachments.length > 0 });
  await sendEmail({ kind: "staff_notice", to, subject, html, text, bookingId: d.bookingId, attachments });
}

// ── Staff ───────────────────────────────────────────────────

export async function sendStaffInvite({ to, name, roleLabel, inviteUrl }: {
  to: string; name: string; roleLabel: string; inviteUrl: string;
}) {
  const subject = `You've been invited to the ${SITE_NAME} staff portal`;
  const body = `<p>Hi ${esc(name)},</p>
     <p>You've been invited to the ${esc(SITE_NAME)} staff portal as <strong>${esc(roleLabel)}</strong>.</p>
     <p>Create your account (or sign in, if you already have one) using this email address: <strong>${esc(to)}</strong>.
        You'll be asked to verify your email, then your access is set up automatically.</p>
     ${button(inviteUrl, "Accept invite")}
     <p style="color:#5E6470;font-size:14px;">This link expires in 48 hours. If it has expired, ask an administrator to resend it.</p>`;
  const text = `Hi ${name},\n\nYou've been invited to the ${SITE_NAME} staff portal as ${roleLabel}.\nCreate your account (or sign in) with this email address (${to}) here:\n${inviteUrl}\n\nThis link expires in 48 hours.`;
  await sendEmail({ kind: "staff_invite", to, subject, html: layout(subject, body), text });
}

// ── Contact form ────────────────────────────────────────────

/** A message from the public contact form, for the team. Reply goes to the sender. */
export function renderContactMessage(m: ContactMessage): { subject: string; html: string; text: string } {
  const subject = `Website message from ${m.name}${m.reference ? ` (${m.reference})` : ""}`;
  const rows: Array<[string, string]> = [
    ["Name", m.name],
    ["Email", m.email],
    ...(m.phone ? [["Phone", m.phone] as [string, string]] : []),
    ...(m.reference ? [["Booking reference", m.reference] as [string, string]] : []),
  ];
  const body = `${heading1("Message from the website")}
     <p style="margin:0 0 16px;">Press Reply to answer ${esc(m.name)} by email.</p>
     <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 16px;font-size:16px;">
       ${rows.map(([k, v]) => `<tr><td style="padding:3px 16px 3px 0;color:${INK2};vertical-align:top;">${esc(k)}</td><td style="padding:3px 0;font-weight:bold;">${esc(v)}</td></tr>`).join("")}
     </table>
     <div style="background:${CREAM};border:1px solid ${LINE};border-radius:12px;padding:16px;white-space:pre-wrap;overflow-wrap:anywhere;">${esc(m.message)}</div>`;
  const text = ["MESSAGE FROM THE WEBSITE", "Press Reply to answer by email.", "", textRows(rows), "", m.message].join("\n");
  return { subject, html: layout(subject, body), text };
}

export async function sendContactMessage(m: ContactMessage) {
  const { subject, html, text } = renderContactMessage(m);
  const to = await settingsReplyTo();
  await sendEmail({ kind: "contact_form", to: to ?? helpAddress(null), subject, html, text, replyTo: m.email });
}

// ── Invoices ────────────────────────────────────────────────

/** An organisation's invoice, with the PDF attached. Throws if it didn't send. */
export async function sendInvoice(d: {
  invoiceId: string; number: string; to: string; contact: string; organisation: string; total: number; dueDate: string;
  accountName: string; bsb: string; accountNumber: string; hires: number; pdf: Buffer;
}) {
  const subject = `Invoice ${d.number} from the ${OPERATOR_NAME}: ${SITE_NAME}`;
  const intro = `Attached is invoice ${d.number} for ${d.organisation}'s ${d.hires === 1 ? "hire" : `${d.hires} hires`} of the ${SITE_NAME}.`;
  const rows: Array<[string, string]> = [
    ["Amount due", invoiceMoney(d.total)],
    ["Pay by", fmtIsoDateLong(d.dueDate)],
    ["Pay to", `${d.accountName}\nBSB ${d.bsb}\nAccount ${d.accountNumber}`],
    ["Payment reference", d.number],
  ];
  const body = `${heading1(`Invoice ${d.number}`)}
     <p style="margin:0 0 8px;">${d.contact ? `Hello ${esc(d.contact)},` : "Hello,"}</p>
     <p style="margin:0;">${esc(intro)}</p>
     ${detailRows(rows)}
     <p style="margin:0;">Each hire is listed in the invoice, with who booked it.</p>`;
  const text = [d.contact ? `Hello ${d.contact},` : "Hello,", "", intro, "", textRows(rows), "", "Each hire is listed in the invoice, with who booked it.", `Questions? ${CONTACT_URL}`].join("\n");
  await sendEmail({
    kind: "invoice", to: d.to, subject, html: layout(subject, body, CONTACT_URL), text, invoiceId: d.invoiceId,
    attachments: [{ filename: `${d.number}.pdf`, content: d.pdf }],
  });
}

/** Tells staff that new drafts are waiting: nothing goes to an organisation until an admin sends it. */
export async function sendInvoiceDraftsNotice(to: string, organisations: string[]) {
  const n = organisations.length;
  const subject = n === 1 ? `Invoice ready to check: ${organisations[0]}` : `${n} invoices ready to check`;
  const url = `${SITE_URL}/admin?section=invoices`;
  const body = `${heading1(n === 1 ? "An invoice is ready to check" : `${n} invoices are ready to check`)}
     <p style="margin:0 0 8px;">${organisations.map(esc).join("<br>")}</p>
     <p style="margin:0;">Nothing has been sent. Check ${n === 1 ? "it" : "each one"}, then press Send.</p>
     ${button(url, "Open invoices")}`;
  await sendEmail({ kind: "invoice_drafts", to, subject, html: layout(subject, body), text: `${organisations.join("\n")}\n\nNothing has been sent. Check and send here:\n${url}` });
}
