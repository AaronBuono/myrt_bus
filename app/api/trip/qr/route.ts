import { NextRequest, NextResponse } from "next/server";
import { rateLimit, clientKey } from "@/lib/rate-limit";
import { createTripLink, findBookingForQr } from "@/lib/queries/trip";
import { qrMessage } from "@/lib/trip-messages";

// QR sticker in the bus → reference → a fresh trip link. References are printed in emails and
// PDFs, so this only opens a booking whose keys are out and whose hire is on now; tries are limited.
export async function POST(req: NextRequest) {
  if (!(await rateLimit(`trip-qr:${clientKey(req.headers)}`, 10, 600))) {
    return NextResponse.json({ error: "Too many attempts. Please wait 10 minutes and try again, or send us a message through the Contact page." }, { status: 429 });
  }
  let body: { reference?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }
  const reference = String(body.reference ?? "").slice(0, 20);
  if (!reference.trim()) return NextResponse.json({ error: "Type your booking reference. It starts with ACB-." }, { status: 400 });

  const found = await findBookingForQr(reference);
  if (!found.ok) {
    return NextResponse.json({ error: qrMessage(found.reason) }, { status: 404 });
  }

  const token = await createTripLink(found.bookingId, "qr");
  if (!token) {
    return NextResponse.json({ error: qrMessage("cancelled") }, { status: 404 });
  }
  return NextResponse.json({ path: `/trip/${token}` });
}
