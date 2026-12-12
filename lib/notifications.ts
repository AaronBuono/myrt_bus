import "server-only";
import { SITE_URL } from "@/lib/site";
import { getBookingEmailData, getAdminNotifyEmails } from "@/lib/queries/booking";
import { sendBookingConfirmation, sendBookingCancelled, sendStaffNotice, staffNoticeAttachments, sendTripLink, type StaffNoticeEvent, type EmailAttachment } from "@/lib/email";
import { createTripLink, wantsTripLinkEmail, getTripPhotosForCheck, PHOTO_SLOTS, type CheckKind } from "@/lib/queries/trip";

// Each of these swallows errors after logging: the booking change has already happened,
// and a failed send is recorded in email_log for the admin to see and resend.

export function manageUrl(token: string): string {
  return `${SITE_URL}/manage/${token}`;
}

export function adminBookingUrl(bookingId: string): string {
  return `${SITE_URL}/admin?section=bookings&bookingId=${bookingId}`;
}

/** Returns whether the email was sent. */
export async function sendConfirmationFor(bookingId: string, token: string, opts: { isChange?: boolean } = {}): Promise<boolean> {
  try {
    const d = await getBookingEmailData(bookingId);
    if (!d) return false;
    await sendBookingConfirmation(d, manageUrl(token), opts);
    return true;
  } catch (err) {
    console.error("Confirmation email failed:", err);
    return false;
  }
}

/**
 * Tells staff (Settings → "Booking notices to", else every active admin) about a new booking,
 * a hirer's date change or cancellation, or a confirmation that bounced. Each notice carries the
 * booking PDF (made once, shared by every recipient).
 */
export async function notifyStaff(bookingId: string, event: StaffNoticeEvent, extraAttachments: EmailAttachment[] = []) {
  try {
    const [d, recipients] = await Promise.all([getBookingEmailData(bookingId), getAdminNotifyEmails()]);
    if (!d || recipients.length === 0) return;
    const attachments = [...(await staffNoticeAttachments(d, event)), ...extraAttachments];
    await Promise.all(
      recipients.map((to) =>
        sendStaffNotice(to, d, event, adminBookingUrl(bookingId), attachments).catch((err) => console.error("Staff notice failed:", err)),
      ),
    );
  } catch (err) {
    console.error("notifyStaff failed:", err);
  }
}

export async function notifyCancelled(bookingId: string, by: "customer" | "staff") {
  try {
    const d = await getBookingEmailData(bookingId);
    if (!d) return;
    await sendBookingCancelled(d, by).catch((err) => console.error("Cancellation email failed:", err));
    await notifyStaff(bookingId, { type: "cancelled", by });
  } catch (err) {
    console.error("notifyCancelled failed:", err);
  }
}

export function tripUrl(token: string): string {
  return `${SITE_URL}/trip/${token}`;
}

/**
 * At key handover: a fresh trip link, emailed to the hirer. Skipped for bookings flagged as
 * having no smartphone. Returns whether it was sent.
 */
export async function sendTripLinkFor(bookingId: string): Promise<boolean> {
  try {
    if (!(await wantsTripLinkEmail(bookingId))) return false;
    const [d, token] = await Promise.all([getBookingEmailData(bookingId), createTripLink(bookingId, "email")]);
    if (!d || !token) return false;
    await sendTripLink(d, tripUrl(token));
    return true;
  } catch (err) {
    console.error("Trip link email failed:", err);
    return false;
  }
}

/** Damage reported at check-in or check-out: tell staff, with the hirer's photos attached. */
export async function notifyDamage(bookingId: string, at: CheckKind, notes: string | null, odometer: number) {
  try {
    const photos = await getTripPhotosForCheck(bookingId, at);
    const ext = (t: string) => (t === "image/png" ? "png" : t === "image/webp" ? "webp" : "jpg");
    const attachments: EmailAttachment[] = photos.map((p) => ({
      filename: `${at === "check_in" ? "check-in" : "check-out"}-${PHOTO_SLOTS.indexOf(p.slot) + 1}-${p.slot}.${ext(p.contentType)}`,
      content: p.data,
    }));
    await notifyStaff(bookingId, { type: "damage", at, notes, odometer, photoCount: attachments.length }, attachments);
  } catch (err) {
    console.error("notifyDamage failed:", err);
  }
}
