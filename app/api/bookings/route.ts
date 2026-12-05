import { NextRequest, NextResponse } from "next/server";
import { bookingSchema, fieldErrors } from "@/lib/validation/booking";
import { rateLimit, clientKey } from "@/lib/rate-limit";
import { canBook } from "@/lib/auth";
import { submitBooking } from "@/lib/booking-submit";

export async function POST(req: NextRequest) {
  if (!(await canBook())) {
    return NextResponse.json({ error: "Online booking isn't open yet." }, { status: 503 });
  }
  if (!(await rateLimit(`booking:${clientKey(req.headers)}`, 5, 600))) {
    return NextResponse.json(
      { error: "Too many booking attempts. Please wait a few minutes and try again." },
      { status: 429 },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const parsed = bookingSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Please check the highlighted fields.", fieldErrors: fieldErrors(parsed.error) },
      { status: 400 },
    );
  }

  return submitBooking(parsed.data);
}
