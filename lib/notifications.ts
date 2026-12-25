import "server-only";
import { after } from "next/server";
import { syncInvoiceDrafts } from "@/lib/queries/invoices";
import { applyNoSmartphoneTransitionsSafely } from "@/lib/queries/no-smartphone";
import { SITE_URL } from "@/lib/site";
import { getBookingEmailData, getAdminNotifyEmails } from "@/lib/queries/booking";
import { sendBookingConfirmation, sendBookingCancelled, sendStaffNotice, staffNoticeAttachments, sendTripLink, sendDropOffLink, sendInvoiceDraftsNotice, type StaffNoticeEvent, type EmailAttachment } from "@/lib/email";
import { createTripLink, wantsTripLinkEmail, getTripPhotosForCheck, getDropOffReadings, PHOTO_SLOTS, type CheckKind } from "@/lib/queries/trip";

// Each of these swallows errors after logging: the booking change has already happened,
// and a failed send is recorded in email_log for the admin to see and resend.

export function manageUrl(token: string): string {
  return `${SITE_URL}/manage/${token}`;
}

export function adminBookingUrl(bookingId: string): string {
  return `${SITE_URL}/admin?section=bookings&bookingId=${bookingId}`;
}

/** Returns whether the email was sent. */
export async function sendConfirmationFor(bookingId: string, token: string, opts: { isChange?: boolean; isCompleted?: boolean } = {}): Promise<boolean> {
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

/** Damage reported at pick-up or drop-off: tell staff, with the hirer's photos attached. */
export async function notifyDamage(bookingId: string, at: CheckKind, notes: string | null, odometer: number) {
  try {
    const photos = await getTripPhotosForCheck(bookingId, at);
    const ext = (t: string) => (t === "image/png" ? "png" : t === "image/webp" ? "webp" : "jpg");
    const attachments: EmailAttachment[] = photos.map((p) => ({
      filename: `${at === "check_in" ? "pick-up" : "drop-off"}-${PHOTO_SLOTS.indexOf(p.slot) + 1}-${p.slot}.${ext(p.contentType)}`,
      content: p.data,
    }));
    await notifyStaff(bookingId, { type: "damage", at, notes, odometer, photoCount: attachments.length }, attachments);
  } catch (err) {
    console.error("notifyDamage failed:", err);
  }
}

/**
 * After the hirer's pick-up photos: a fresh link for the drop-off, in case they closed the page.
 * Returns whether it was sent.
 */
export async function sendDropOffLinkFor(bookingId: string): Promise<boolean> {
  try {
    if (!(await wantsTripLinkEmail(bookingId))) return false;
    const [d, token] = await Promise.all([getBookingEmailData(bookingId), createTripLink(bookingId, "email")]);
    if (!d || !token) return false;
    await sendDropOffLink(d, tripUrl(token));
    return true;
  } catch (err) {
    console.error("Drop-off link email failed:", err);
    return false;
  }
}

/** "Bus picked up" to the booking-notices address (keys handed over, or marked out automatically). */
export async function notifyPickedUp(bookingId: string, by: string | null, opts: { auto?: boolean } = {}) {
  await notifyStaff(bookingId, { type: "picked_up", by, auto: opts.auto });
}

/** "Bus dropped off" to the booking-notices address, with the drop-off readings when known. */
export async function notifyDroppedOff(bookingId: string, how: "hirer" | "staff" | "keys_back" | "auto", by: string | null = null) {
  try {
    const r = await getDropOffReadings(bookingId);
    await notifyStaff(bookingId, { type: "dropped_off", how, by, ...r });
  } catch (err) {
    console.error("notifyDroppedOff failed:", err);
  }
}

/**
 * Moves no-smartphone bookings along (see applyNoSmartphoneTransitions) and, after the page
 * has been sent, pings the booking-notices address for each automatic pick-up and drop-off.
 * Call at the top of every staff page.
 */
export async function runNoSmartphoneSweep(): Promise<void> {
  await applyNoSmartphoneTransitionsSafely(({ pickedUpIds, returnedIds }) => {
    after(async () => {
      for (const id of pickedUpIds) await notifyPickedUp(id, null, { auto: true });
      for (const id of returnedIds) await notifyDroppedOff(id, "auto");
    });
  });
}

/** Brings the invoice drafts up to date and emails staff once about each new one. Nothing goes to an organisation. */
export async function refreshInvoiceDrafts(): Promise<void> {
  const created = await syncInvoiceDrafts();
  if (created.length === 0) return;
  after(async () => {
    try {
      const organisations = created.map((c) => c.organisation).sort();
      await Promise.all((await getAdminNotifyEmails()).map((to) =>
        sendInvoiceDraftsNotice(to, organisations).catch((err) => console.error("Invoice drafts notice failed:", err))));
    } catch (err) {
      console.error("Invoice drafts notice failed:", err);
    }
  });
}
