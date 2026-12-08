import "server-only";
import { SITE_URL } from "@/lib/site";
import { getBookingEmailData, getAdminNotifyEmails } from "@/lib/queries/booking";
import { sendBookingConfirmation, sendBookingCancelled, sendStaffNotice, staffNoticeAttachments, type StaffNoticeEvent } from "@/lib/email";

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
export async function notifyStaff(bookingId: string, event: StaffNoticeEvent) {
  try {
    const [d, recipients] = await Promise.all([getBookingEmailData(bookingId), getAdminNotifyEmails()]);
    if (!d || recipients.length === 0) return;
    const attachments = await staffNoticeAttachments(d, event);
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
