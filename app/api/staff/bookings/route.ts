import { NextRequest, NextResponse } from "next/server";
import { staffBookingSchema, paperBookingSchema, fieldErrors, type StaffSource } from "@/lib/validation/booking";
import { getUser, canUseCounter } from "@/lib/auth";
import { submitBooking } from "@/lib/booking-submit";

/**
 * Staff booking on a hirer's behalf. No BOOKINGS_OPEN gate and no per-IP rate limit
 * (one counter makes many bookings); the staff login is the gate instead.
 *
 * The source comes from the role, not the browser: WAW staff always book as "waw";
 * an admin books as "paper" (copied from the paper book) or "admin" (taken directly).
 */
export async function POST(req: NextRequest) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  if (!canUseCounter(user)) return NextResponse.json({ error: "Your account can't make bookings." }, { status: 403 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const requested = (body as { source?: unknown } | null)?.source;
  let source: StaffSource;
  if (user.role === "admin") {
    if (requested !== "paper" && requested !== "admin") {
      return NextResponse.json({ error: "Choose whether this is a paper booking or one you're taking now." }, { status: 400 });
    }
    source = requested;
  } else {
    source = "waw";
  }

  // Old paper forms often lack phone, address and licence details: only those are optional there.
  const parsed = source === "paper"
    ? paperBookingSchema.safeParse(body) as ReturnType<typeof staffBookingSchema.safeParse>
    : staffBookingSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Please check the highlighted fields.", fieldErrors: fieldErrors(parsed.error) },
      { status: 400 },
    );
  }

  // No hirer email: the confirmation (with the manage link) goes to the staff member instead.
  const d = { ...parsed.data, contactEmail: parsed.data.contactEmail || user.email.toLowerCase() };
  // No smartphone: the portal marks the bus out and back at the booked times (lib/queries/no-smartphone.ts).
  const noSmartphone = (body as { noSmartphone?: unknown }).noSmartphone === true;
  // They saw the "no key would be free" warning and are booking anyway.
  const keyShortageOk = (body as { keyShortageOk?: unknown }).keyShortageOk === true;
  return submitBooking(d, { userId: user.id, label: user.displayName, source, noSmartphone, keyShortageOk });
}
