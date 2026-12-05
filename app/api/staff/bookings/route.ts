import { NextRequest, NextResponse } from "next/server";
import { staffBookingSchema, fieldErrors } from "@/lib/validation/booking";
import { getUser, canUseCounter } from "@/lib/auth";
import { submitBooking } from "@/lib/booking-submit";

/**
 * WAW staff booking on a hirer's behalf. No BOOKINGS_OPEN gate and no per-IP rate limit
 * (one counter makes many bookings); the staff login is the gate instead.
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

  const parsed = staffBookingSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Please check the highlighted fields.", fieldErrors: fieldErrors(parsed.error) },
      { status: 400 },
    );
  }

  // No hirer email: the confirmation (with the manage link) goes to the staff member instead.
  const d = { ...parsed.data, contactEmail: parsed.data.contactEmail || user.email.toLowerCase() };
  return submitBooking(d, { userId: user.id, label: user.displayName });
}
