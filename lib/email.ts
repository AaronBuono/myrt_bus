import "server-only";
import { Resend } from "resend";
import { sql } from "@/lib/db";
import { SITE_NAME, SITE_URL, OPERATOR_NAME, BUS_PARKING, RETURN_INSTRUCTION, DEFAULT_HELP_EMAIL, HELP_TEAM } from "@/lib/site";
import type { StaffSource } from "@/lib/validation/booking";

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
export type EmailKind = "booking_confirmation" | "booking_cancelled" | "staff_notice" | "staff_invite" | "trip_link";

// ── Templating ──────────────────────────────────────────────

export function esc(s: unknown): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const NAVY = "#002868";
const INK = "#1A1A1A";
const INK2 = "#4A5160";
const LINE = "#D5D9E2";
const FONT = "Arial,Helvetica,sans-serif"; // web fonts fail in many mail apps (Outlook especially)

/**
 * Shared layout for every email (hirer and staff). Lions logo + name on navy, 17px body, help footer.
 * No phone numbers anywhere: the help email is the only contact.
 */
function layout(title: string, bodyHtml: string, opts: { helpEmail?: string | null } = {}): string {
  const help = opts.helpEmail
    ? `<p style="margin:0 0 6px;">Questions? Please contact ${esc(HELP_TEAM)} at <a href="mailto:${esc(opts.helpEmail)}" style="color:${NAVY};font-weight:bold;">${esc(opts.helpEmail)}</a></p>`
    : "";
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:#F4F5F7;font-family:${FONT};color:${INK};">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F5F7;padding:20px 10px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border:1px solid ${LINE};border-radius:12px;overflow:hidden;">
        <tr><td style="background:${NAVY};padding:18px 24px;">
          <table role="presentation" cellpadding="0" cellspacing="0"><tr>
            <td style="padding-right:14px;vertical-align:middle;"><img src="${SITE_URL}/logo-lions.png" width="48" height="45" alt="Lions" style="display:block;border:0;"></td>
            <td style="vertical-align:middle;">
              <p style="margin:0;font-size:20px;font-weight:bold;color:#ffffff;font-family:${FONT};">${esc(SITE_NAME)}</p>
              <p style="margin:2px 0 0;font-size:14px;color:#D6DEEE;font-family:${FONT};">Run by the ${esc(OPERATOR_NAME)}</p>
            </td>
          </tr></table>
        </td></tr>
        <tr><td style="padding:28px 24px;font-size:17px;line-height:1.55;font-family:${FONT};">
          ${bodyHtml}
        </td></tr>
        <tr><td style="padding:18px 24px;border-top:1px solid ${LINE};background:#F4F5F7;font-size:15px;line-height:1.5;color:${INK2};font-family:${FONT};">
          ${help}
          <p style="margin:0;"><a href="${SITE_URL}" style="color:${NAVY};">${esc(SITE_URL.replace(/^https?:\/\//, ""))}</a> &middot; Run by the ${esc(OPERATOR_NAME)}</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
}

/** Navy, 52px tall, built from a table cell so Outlook still draws it as a button. */
function button(href: string, label: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0;"><tr>
    <td style="background:${NAVY};border-radius:10px;">
      <a href="${esc(href)}" style="display:inline-block;padding:16px 28px;color:#ffffff;text-decoration:none;font-weight:bold;font-size:18px;line-height:20px;font-family:${FONT};border-radius:10px;">${esc(label)}</a>
    </td>
  </tr></table>`;
}

const heading1 = (t: string) => `<h1 style="font-size:24px;line-height:1.25;margin:0 0 12px;color:${NAVY};font-family:${FONT};">${esc(t)}</h1>`;

/** Label above value, always: side-by-side columns squeeze dates onto two lines on phones. */
function detailRows(rows: Array<[string, string]>): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:16px 0;">
    ${rows
      .map(
        ([k, v]) => `<tr><td style="padding:10px 0;border-bottom:1px solid ${LINE};font-family:${FONT};">
          <p style="margin:0;font-size:15px;color:${INK2};">${esc(k)}</p>
          <p style="margin:2px 0 0;font-size:17px;font-weight:bold;color:${INK};">${esc(v).replace(/\n/g, "<br>")}</p>
        </td></tr>`,
      )
      .join("")}
  </table>`;
}

/** The reference in large type at the top of hirer emails. */
function referenceBox(reference: string, label = "Your booking reference"): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:16px 0 4px;"><tr>
    <td style="background:#EEF2FA;border:1px solid #C5D2EC;border-radius:12px;padding:14px 18px;font-family:${FONT};">
      <p style="margin:0;font-size:15px;color:${INK2};">${esc(label)}</p>
      <p style="margin:2px 0 0;font-size:28px;font-weight:bold;letter-spacing:1px;color:${NAVY};">${esc(reference)}</p>
    </td>
  </tr></table>`;
}

function noteBox(text: string): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0;"><tr>
    <td style="background:#FDF6E8;border:1px solid #E9D2A6;border-radius:12px;padding:14px 18px;font-size:17px;font-weight:bold;color:${INK};font-family:${FONT};">${esc(text)}</td>
  </tr></table>`;
}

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
      INSERT INTO email_log (booking_id, kind, to_address, subject, resend_email_id, status, error)
      VALUES (${opts.bookingId ?? null}::uuid, ${opts.kind}, ${opts.to}, ${opts.subject},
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
  returnText: string;
  hireDays: number;
  destination: string;
  zoneName: string;
  ratePerDay: number;
  amountDue: number;
  category: "a" | "c";
  isInvoicedOrg: boolean;
  source: "online" | StaffSource;
  replacesReference?: string | null;  // set on a booking that replaced another (date change)
  pickupLocation: { name: string; address: string; phone: string; hoursText: string } | null;
  conditions: { version: number; content: string; acceptedText: string } | null;
  replyTo: string | null;
}

const money = (n: number) => `$${n.toFixed(2)}`;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function paymentLine(d: BookingEmailData): string {
  if (d.category === "c") return "No payment required.";
  if (d.isInvoicedOrg) return "Your organisation will be invoiced. No payment is needed at pickup.";
  return `Amount due at pickup: ${money(d.amountDue)}. Please bring this email and the driver's licence.`;
}

function costText(d: BookingEmailData): string {
  if (d.category === "c") return "No charge";
  // Legacy rows may not follow rate x days: then show the total only.
  const breakdown =
    Math.abs(d.ratePerDay * d.hireDays - d.amountDue) < 0.005 ? `\n${money(d.ratePerDay)} a day x ${plural(d.hireDays, "day")}` : "";
  return `${money(d.amountDue)}${breakdown}`;
}

type Rows = Array<[string, string]>;

function tripRows(d: BookingEmailData): Rows {
  return [
    ["Reference", d.reference],
    ["Pick up", d.pickupText],
    ["Return", d.returnText],
    ["Hire length", plural(d.hireDays, "day")],
    ["Destination", d.destination],
    ["Area", d.zoneName],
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

const h2 = (t: string) => `<h2 style="font-size:19px;line-height:1.3;margin:28px 0 0;color:${NAVY};font-family:${FONT};">${esc(t)}</h2>`;

/** Where to get the key and the bus. Never a phone number: the help email is our only contact. */
function locationBlock(d: BookingEmailData): { html: string; text: string } {
  const loc = d.pickupLocation;
  if (!loc) return { html: "", text: "" };
  const lines = [loc.name, loc.address, loc.hoursText ? `Open ${loc.hoursText}` : ""].filter(Boolean);
  const bus = `${BUS_PARKING.name}, ${BUS_PARKING.address}`;
  return {
    html: `${h2("Get the key")}
      <p style="margin:6px 0 0;">${lines.map(esc).join("<br>")}</p>
      ${h2("Get the bus")}
      <p style="margin:6px 0 0;">${esc(bus)}</p>
      <p style="margin:6px 0 0;color:${INK2};">${esc(RETURN_INSTRUCTION)}</p>`,
    text: `GET THE KEY\n${lines.join("\n")}\n\nGET THE BUS\n${bus}\n${RETURN_INSTRUCTION}`,
  };
}

/** The short version for the email body: what the hirer needs on the day. */
function pickupRows(d: BookingEmailData): Rows {
  return [
    ["Reference", d.reference],
    ["Pick up", d.pickupText],
    ["Return", d.returnText],
    ["Destination", d.destination],
    ["Cost", d.category === "c" ? "No charge" : money(d.amountDue)],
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
  opts: { isChange?: boolean; hasPdf?: boolean } = {},
): { subject: string; html: string; text: string } {
  const heading = opts.isChange ? "Your new dates are booked" : "You're booked";
  const intro = opts.isChange
    ? d.replacesReference
      ? `Your booking has a new reference. Your old reference ${d.replacesReference} and its link no longer work, so please keep this email instead.`
      : "Your new dates are confirmed. This email replaces your previous confirmation: the old reference and link no longer work."
    : d.source === "paper"
      ? "We've moved your paper booking into our new online booking system. Keep this email; you'll need the reference when you pick up the key."
      : "Thanks for booking the Alpine Community Bus. Keep this email; you'll need the reference when you pick up the key.";
  const attached = opts.hasPdf === false
    ? ""
    : "Your full booking details, drivers and the conditions you agreed to are in the attached PDF.";
  const loc = locationBlock(d);
  const rows = pickupRows(d).filter(([k]) => k !== "Reference");

  const html = layout(
    `${heading}: ${d.reference}`,
    `${heading1(heading)}
     <p style="margin:0 0 8px;">Hi ${esc(d.contactName)},</p>
     <p style="margin:0;">${esc(intro)}</p>
     ${referenceBox(d.reference, opts.isChange ? "Your new booking reference" : "Your booking reference")}
     ${detailRows(rows)}
     ${noteBox(paymentLine(d))}
     ${loc.html}
     ${h2("Need to change or cancel?")}
     <p style="margin:6px 0 0;">Use your private link. Please don't share it: anyone with it can change this booking.</p>
     ${button(manageUrl, "Manage my booking")}
     ${attached ? `<p style="margin:0;font-size:16px;color:${INK2};">${esc(attached)}</p>` : ""}`,
    { helpEmail: d.replyTo },
  );

  const help = d.replyTo ? `Questions about your booking? Please contact ${HELP_TEAM} at ${d.replyTo}.` : "";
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

export async function sendBookingConfirmation(d: BookingEmailData, manageUrl: string, opts: { isChange?: boolean } = {}) {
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
  const subject = `Booking cancelled: ${d.reference}`;
  const intro =
    by === "customer"
      ? "As you asked, your booking has been cancelled."
      : "Your booking has been cancelled by the Alpine Community Bus team. If you weren't expecting this, please get in touch.";
  const rows: Array<[string, string]> = [
    ["Reference", d.reference],
    ["Was picking up", d.pickupText],
    ["Was returning", d.returnText],
  ];
  const html = layout(
    subject,
    `${heading1("Booking cancelled")}
     <p style="margin:0 0 8px;">Hi ${esc(d.contactName)},</p>
     <p style="margin:0;">${esc(intro)}</p>
     ${detailRows(rows)}
     <p style="margin:0;">The bus is now free for others on these dates. You're welcome to book again any time.</p>
     ${button(`${SITE_URL}/book`, "Book again")}`,
    { helpEmail: d.replyTo },
  );
  const help = d.replyTo ? `Questions? Please contact ${HELP_TEAM} at ${d.replyTo}.` : "";
  const text = [`BOOKING CANCELLED`, "", `Hi ${d.contactName},`, intro, "", textRows(rows), "", `Book again: ${SITE_URL}/book`, ...(help ? ["", help] : [])].join("\n");
  return { subject, html, text };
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

// ── Trip link (sent when WAW hands over the key) ────────────

/** "You have the keys: check in before you drive." Built without sending, for tests and previews. */
export function renderTripLink(d: BookingEmailData, tripUrl: string): { subject: string; html: string; text: string } {
  const subject = `Check in before you drive: ${d.reference}`;
  const steps = [
    "At the bus, open the link below on your phone.",
    "Type the odometer reading and take 5 photos: front, back, left side, right side and the dashboard.",
    `When you bring the bus back, open the same link again and check out the same way. ${RETURN_INSTRUCTION}`,
  ];
  const note = "Your photos are the record of the bus's condition and fuel when you took it and when you returned it. Please photograph the bus, not people.";
  const help = d.replyTo ? `Problem checking in? Please contact ${HELP_TEAM} at ${d.replyTo}.` : "";
  const html = layout(
    subject,
    `${heading1("You have the keys")}
     <p style="margin:0 0 8px;">Hi ${esc(d.contactName)},</p>
     <p style="margin:0;">Before you drive off, please check the bus in. It takes about 3 minutes.</p>
     ${button(tripUrl, "Check in now")}
     ${h2("How it works")}
     <ol style="margin:8px 0 0;padding-left:24px;">${steps.map((s) => `<li style="margin:6px 0;">${esc(s)}</li>`).join("")}</ol>
     <p style="margin:16px 0 0;font-size:16px;color:${INK2};">${esc(note)}</p>
     ${h2("No email to hand?")}
     <p style="margin:6px 0 0;">Scan the QR code inside the bus and enter your reference:</p>
     ${referenceBox(d.reference)}`,
    { helpEmail: d.replyTo },
  );
  const text = [
    "YOU HAVE THE KEYS",
    "",
    `Hi ${d.contactName},`,
    "Before you drive off, please check the bus in. It takes about 3 minutes.",
    "",
    `Check in: ${tripUrl}`,
    "",
    ...steps.map((s, i) => `${i + 1}. ${s}`),
    "",
    note,
    `No email to hand? Scan the QR code inside the bus and enter your reference ${d.reference}.`,
    help,
  ].filter((l, i, a) => l !== "" || a[i - 1] !== "").join("\n");
  return { subject, html, text };
}

export async function sendTripLink(d: BookingEmailData, tripUrl: string) {
  const { subject, html, text } = renderTripLink(d, tripUrl);
  await sendEmail({ kind: "trip_link", to: d.contactEmail, subject, html, text, bookingId: d.bookingId, replyTo: d.replyTo });
}

// ── Staff notices (shared inbox) ────────────────────────────

export type StaffNoticeEvent =
  | { type: "new" }
  | { type: "changed"; by: "customer" | "staff" }
  | { type: "cancelled"; by: "customer" | "staff" }
  | { type: "bounced"; to: string; error: string | null }
  | { type: "damage"; at: "check_in" | "check_out"; notes: string | null; odometer: number; photoCount: number };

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
        return { subject: `New booking ${d.reference}: ${d.pickupText}`, heading: "New booking", note: "" };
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
        const at = e.at === "check_in" ? "check-in (before the trip)" : "check-out (after the trip)";
        return {
          subject: `Damage reported ${d.reference} at ${e.at === "check_in" ? "check-in" : "check-out"}`,
          heading: `Damage reported at ${at}`,
          note: `The hirer said: "${e.notes || "(no description)"}". Odometer ${e.odometer} km. ${e.photoCount ? `Their ${e.photoCount} photos are attached.` : "No photos were attached."}${e.at === "check_in" ? " This may be damage from the previous hire: compare with the previous booking's check-out photos." : ""}`,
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
    ["Cost", d.category === "c" ? "No charge" : `${money(d.amountDue)}${d.isInvoicedOrg ? " (invoiced)" : ""}`],
    ["Booked via", SOURCE_LABELS[d.source]],
  ];
  const html = layout(
    subject,
    `${heading1(heading)}
     ${note ? `<p style="margin:0;">${esc(note)}</p>` : ""}
     ${detailRows(rows)}
     ${button(adminUrl, "Open in admin")}
     ${opts.hasPdf ? `<p style="margin:0;font-size:16px;color:${INK2};">${esc(STAFF_PDF_NOTE)}</p>` : ""}`,
  );
  const text = [heading.toUpperCase(), note, "", textRows(rows), "", `Open in admin: ${adminUrl}`, ...(opts.hasPdf ? ["", STAFF_PDF_NOTE] : [])]
    .filter((l, i) => l !== "" || i > 1)
    .join("\n");
  return { subject, html, text };
}

const STAFF_PDF_NOTE = "The full booking (every form detail, drivers and the conditions agreed to) is in the attached PDF.";

/** The PDF for a notice: the booking as it now stands, marked cancelled for a cancellation. */
export function staffNoticeAttachments(d: BookingEmailData, e: StaffNoticeEvent): Promise<EmailAttachment[]> {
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
     <p style="color:${INK2};font-size:15px;">This link expires in 48 hours. If it has expired, ask an administrator to resend it.</p>`;
  const text = `Hi ${name},\n\nYou've been invited to the ${SITE_NAME} staff portal as ${roleLabel}.\nCreate your account (or sign in) with this email address (${to}) here:\n${inviteUrl}\n\nThis link expires in 48 hours.`;
  await sendEmail({ kind: "staff_invite", to, subject, html: layout(subject, body), text });
}
