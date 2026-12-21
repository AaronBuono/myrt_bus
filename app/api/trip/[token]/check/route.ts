import { NextRequest, NextResponse, after } from "next/server";
import { hashToken, looksLikeToken } from "@/lib/tokens";
import { rateLimit, clientKey } from "@/lib/rate-limit";
import { getTripByTokenHash, isCheckKind, submitTripCheck, purgeOldTripPhotos } from "@/lib/queries/trip";
import { notifyDamage, notifyDroppedOff, notifyStaff, sendDropOffLinkFor } from "@/lib/notifications";
import { TRIP_LINK_EXPIRED, PHOTO_LABELS } from "@/lib/trip-messages";
import { IS_TEST_SITE } from "@/lib/site";
import { fmtDateTime } from "@/lib/time";

function parseOdometer(v: unknown): number | null {
  const n = Number(String(v ?? "").replace(/[\s,]/g, ""));
  return Number.isInteger(n) && n >= 0 && n < 10_000_000 ? n : null;
}

function yesNo(v: unknown): boolean | null {
  return v === true || v === "yes" ? true : v === false || v === "no" ? false : null;
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  if (!(await rateLimit(`trip-check:${clientKey(req.headers)}`, 20, 600))) {
    return NextResponse.json({ error: "Too many attempts. Please wait a few minutes and try again." }, { status: 429 });
  }
  const { token } = await params;
  if (!looksLikeToken(token)) return NextResponse.json({ error: TRIP_LINK_EXPIRED }, { status: 404 });

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }
  const kind = body.kind;
  if (!isCheckKind(kind)) return NextResponse.json({ error: "Invalid request" }, { status: 400 });

  const odometer = parseOdometer(body.odometer);
  if (odometer === null) return NextResponse.json({ error: "Type the odometer reading in whole kilometres, for example 123456.", field: "odometer" }, { status: 400 });

  const damageReported = yesNo(body.damage);
  if (damageReported === null) return NextResponse.json({ error: "Is there any damage or a problem? Choose yes or no.", field: "damage" }, { status: 400 });
  const damageNotes = String(body.damageNotes ?? "").trim().slice(0, 2000) || null;
  if (damageReported && !damageNotes) return NextResponse.json({ error: "Please describe the damage or problem.", field: "damageNotes" }, { status: 400 });

  let fuelFull: boolean | null = null;
  let busCleaned: boolean | null = null;
  if (kind === "check_out") {
    fuelFull = yesNo(body.fuelFull);
    busCleaned = yesNo(body.busCleaned);
    if (fuelFull === null) return NextResponse.json({ error: "Is the fuel tank full? Choose yes or no.", field: "fuelFull" }, { status: 400 });
    if (busCleaned === null) return NextResponse.json({ error: "Is the bus clean inside? Choose yes or no.", field: "busCleaned" }, { status: 400 });
  }

  const trip = await getTripByTokenHash(hashToken(token));
  if (!trip) return NextResponse.json({ error: TRIP_LINK_EXPIRED }, { status: 404 });

  // Photos are optional on the test site only (staging, local), so AJ can test quickly. Never in production.
  const result = await submitTripCheck(trip.id, { kind, odometer, damageReported, damageNotes, fuelFull, busCleaned, requirePhotos: !IS_TEST_SITE });
  if (!result.ok) {
    switch (result.error) {
      case "too_early":
        return NextResponse.json({ error: `The pick-up check opens at ${fmtDateTime(result.opensAt!)}, 3 hours before your booked pick-up. Please come back then.` }, { status: 409 });
      case "already_done":
        return NextResponse.json({ error: `You've already ${kind === "check_in" ? "done the pick-up" : "dropped off the bus"} for this booking.` }, { status: 409 });
      case "missing_photos":
        return NextResponse.json({
          error: `Please add the ${result.missing!.map((s) => PHOTO_LABELS[s].title.toLowerCase()).join(", ")} photo${result.missing!.length === 1 ? "" : "s"}.`,
          field: "photos",
          missing: result.missing,
        }, { status: 400 });
      case "odometer_lower":
        return NextResponse.json({
          error: `That reading is lower than at pick-up (${result.odometerOut!.toLocaleString("en-AU")} km). Please check the odometer again.`,
          field: "odometer",
        }, { status: 400 });
      default:
        return NextResponse.json({ error: TRIP_LINK_EXPIRED }, { status: 404 });
    }
  }

  after(async () => {
    if (damageReported) await notifyDamage(trip.id, kind, damageNotes, odometer);
    // In case they close the page: the link to use when they bring the bus back.
    if (kind === "check_in") await sendDropOffLinkFor(trip.id);
    // The booking-notices address hears the hirer has the bus (separate from WAW's "Keys handed over").
    if (kind === "check_in") await notifyStaff(trip.id, { type: "hirer_picked_up", odometer, damageReported });
    // The booking just moved to "dropped off": ping the booking-notices address.
    if (result.closed) await notifyDroppedOff(trip.id, "hirer");
    await purgeOldTripPhotos().catch((err) => console.error("Photo clean-up failed:", err));
  });
  return NextResponse.json({ ok: true, closed: result.closed, kmUsed: result.kmUsed });
}
