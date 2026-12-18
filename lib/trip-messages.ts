import { HELP_TEAM, CONTACT_URL } from "@/lib/site";

// Plain-English messages shared by the trip pages and API routes.

export const TRIP_LINK_EXPIRED =
  "This pick-up and drop-off link no longer works. It may have expired or the booking was cancelled. Scan the QR code in the bus and enter your booking reference, or send us a message through the Contact page on our website.";

/** Messages for /qr. */
export function qrMessage(reason: "not_found" | "replaced" | "cancelled" | "checked_out" | "not_picked_up" | "too_late"): string {
  const contact = `Any queries, please send ${HELP_TEAM} a message: ${CONTACT_URL.replace(/^https?:\/\//, "")}`;
  switch (reason) {
    case "not_found":
      return "We couldn't find that booking reference. Check it against your confirmation email. It starts with ACB-.";
    case "replaced":
      return `That booking's dates were changed, so it has a new reference. Please use the reference in your latest email. ${contact}`;
    case "cancelled":
      return `That booking was cancelled. If you have a newer booking, use the reference in your latest email. ${contact}`;
    case "checked_out":
      return `The bus has already been dropped off for this booking, so there's nothing more to do. ${contact}`;
    case "not_picked_up":
      return `The key handover for this booking hasn't been recorded yet. Collect the key from WAW staff first, then try again. ${contact}`;
    case "too_late":
      return `This booking has finished, so the bus can no longer be picked up or dropped off with it. ${contact}`;
  }
}

export const PHOTO_LABELS: Record<string, { title: string; hint: string }> = {
  front: { title: "Front", hint: "Stand back so the whole front of the bus is in the photo." },
  back: { title: "Back", hint: "The whole back of the bus, including the bumper." },
  left: { title: "Left side", hint: "The whole left (passenger) side, front to back." },
  right: { title: "Right side", hint: "The whole right (driver) side, front to back." },
  dash: { title: "Dashboard", hint: "Fuel gauge and odometer must be readable. Turn the ignition on." },
  cabin: { title: "Inside the bus", hint: "From the front, looking down the aisle so all the passenger seats show." },
};
