import { NextRequest, NextResponse } from "next/server";
import { hashToken, looksLikeToken } from "@/lib/tokens";
import { rateLimit, clientKey } from "@/lib/rate-limit";
import { getTripByTokenHash, isCheckKind, isPhotoSlot, saveTripPhoto } from "@/lib/queries/trip";
import { readUploadedPhoto } from "@/lib/trip-photo";
import { TRIP_LINK_EXPIRED } from "@/lib/trip-messages";

// One photo per request, so a dropout in the car park loses one photo, not all five.
export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  if (!(await rateLimit(`trip-photo:${clientKey(req.headers)}`, 80, 600))) {
    return NextResponse.json({ error: "Too many uploads. Please wait a few minutes and try again." }, { status: 429 });
  }
  const { token } = await params;
  if (!looksLikeToken(token)) return NextResponse.json({ error: TRIP_LINK_EXPIRED }, { status: 404 });

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "The photo didn't arrive. Please try again." }, { status: 400 });
  }
  const kind = form.get("kind");
  const slot = form.get("slot");
  if (!isCheckKind(kind) || !isPhotoSlot(slot)) return NextResponse.json({ error: "Invalid request" }, { status: 400 });

  const trip = await getTripByTokenHash(hashToken(token));
  if (!trip) return NextResponse.json({ error: TRIP_LINK_EXPIRED }, { status: 404 });

  const photo = await readUploadedPhoto(form.get("photo"));
  if (!photo.ok) return NextResponse.json({ error: photo.error }, { status: 400 });

  const saved = await saveTripPhoto(trip.id, kind, slot, photo.contentType, photo.data);
  if (!saved) return NextResponse.json({ error: "This step has already been sent, so photos can't be changed." }, { status: 409 });
  return NextResponse.json({ ok: true });
}
