// Plain-English messages shared by the trip pages and API routes.

export const TRIP_LINK_EXPIRED =
  "This check-in link no longer works. It may have expired or the booking was cancelled. Scan the QR code in the bus and enter your booking reference, or email us for help.";

export const QR_MESSAGES = {
  not_found: "We couldn't find that booking reference. Check it against your confirmation email. It starts with ACB-.",
  replaced: "That booking's dates were changed, so it has a new reference. Please use the reference in your latest email.",
  cancelled: "That booking was cancelled. Please use the reference in your latest email, or email us for help.",
  not_picked_up: "The keys for this booking haven't been recorded as handed over yet. Collect the keys from WAW first, or email us if you already have them.",
  too_early: "Check-in opens 3 hours before your pick-up time. Please come back closer to your pick-up.",
  too_late: "This booking has finished, so it can no longer be checked in or out. Email us if you need help.",
} as const;

export const PHOTO_LABELS: Record<string, { title: string; hint: string }> = {
  front: { title: "Front", hint: "Stand back so the whole front of the bus is in the photo." },
  back: { title: "Back", hint: "The whole back of the bus, including the bumper." },
  left: { title: "Left side", hint: "The whole left (passenger) side, front to back." },
  right: { title: "Right side", hint: "The whole right (driver) side, front to back." },
  dash: { title: "Dashboard", hint: "Fuel gauge and odometer must be readable. Turn the ignition on." },
};
