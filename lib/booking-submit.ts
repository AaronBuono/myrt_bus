import "server-only";
import { NextResponse, after } from "next/server";
import { lookupCustomerCode, getPricingSnapshot, getCurrentConditions, createBooking, getHireWindows, getPickupPlace } from "@/lib/queries/booking";
import { hireWindowError, checkKeyPickup } from "@/lib/hours";
import { keyShortage } from "@/lib/key-supply";
import { getKeySupply } from "@/lib/queries/keys";
import { startsTooFarAhead, type BookingData, type StaffSource } from "@/lib/validation/booking";
import { isOverlapViolation } from "@/lib/reference";
import { melbourneToUtc, nowInMelbourne } from "@/lib/time";
import { TO_BE_CONFIRMED } from "@/lib/payment";
import { sendConfirmationFor, notifyStaff } from "@/lib/notifications";

/**
 * Everything after validation, shared by the public booking route and the staff route:
 * time checks, zone, conditions version, insert, overlap, and the confirmation email.
 * `staff.pending`: WAW is holding the bus with some details still to come (details_pending).
 * A paper booking skips the opening-hours check: its times were agreed before the portal existed.
 */
export async function submitBooking(d: BookingData, staff?: { userId: string; label: string; source: StaffSource; noSmartphone?: boolean; keyShortageOk?: boolean; pending?: boolean }) {
  if (melbourneToUtc(d.startDate, d.pickupTime).getTime() <= Date.now()) {
    return NextResponse.json(
      { error: "The pick-up time has already passed.", fieldErrors: { pickupTime: "Choose a pick-up time in the future" } },
      { status: 400 },
    );
  }

  if (startsTooFarAhead(d.startDate)) {
    return NextResponse.json({ error: "Bookings can be made up to 12 months ahead." }, { status: 400 });
  }

  try {
    const [{ zones, additionalDayRate }, conditions, org, windows, keySupply] = await Promise.all([
      getPricingSnapshot(),
      getCurrentConditions(),
      d.customerCode ? lookupCustomerCode(d.customerCode) : Promise.resolve(null),
      getHireWindows(),
      getKeySupply(),
    ]);

    if (d.customerCode && !org) {
      const message = "We don't recognise that customer code. Check it with your organisation, or leave it blank.";
      return NextResponse.json({ error: message, fieldErrors: { customerCode: message } }, { status: 400 });
    }

    // Staff can hand the key over themselves, so only online bookings are held to "can still get the key".
    const outside = staff?.source === "paper" ? null : hireWindowError(d, windows, staff ? undefined : nowInMelbourne());
    if (outside) {
      return NextResponse.json({ error: outside.message, fieldErrors: { [outside.field]: outside.message } }, { status: 400 });
    }
    // Out-of-hours pick-up: when the hirer will collect the key. Required online; staff may leave it.
    const keyCheck = staff?.source === "paper"
      ? ({ ok: true, value: null } as const)
      : checkKeyPickup(windows, d, d.keyPickup, { required: !staff, now: staff ? undefined : nowInMelbourne() });
    if (!keyCheck.ok) {
      return NextResponse.json({ error: keyCheck.message, fieldErrors: { keyPickup: keyCheck.message } }, { status: 400 });
    }

    // No key would be free: refused online; staff are warned and can book anyway.
    const noKey = staff?.keyShortageOk ? null : keyShortage(keySupply, d, { keyPickup: keyCheck.value, now: staff ? undefined : nowInMelbourne() });
    if (noKey) {
      return NextResponse.json({ error: noKey, code: "key_shortage", fieldErrors: { keyShortage: noKey } }, { status: 409 });
    }

    const pending = staff?.pending === true;
    const zone = zones.find((z) => z.id === d.zoneId) ?? null;
    if (!zone && !(pending && !d.zoneId)) return NextResponse.json({ error: "Please choose a destination zone." }, { status: 400 });

    // No published conditions means nobody can agree to them, so nobody can book.
    if (!conditions) {
      return NextResponse.json(
        { error: "The conditions of use couldn't be loaded. Please contact us before booking.", code: "no_conditions" },
        { status: 503 },
      );
    }

    // The booker must have agreed to the version that is current now (a pending booking agrees later).
    if (!pending && d.conditionsVersionId !== conditions.id) {
      return NextResponse.json(
        {
          error: "The conditions of use were updated while you were booking. Please read them again and tick the box to agree.",
          code: "conditions_changed",
          conditions: { id: conditions.id, version: conditions.version, content: conditions.content },
        },
        { status: 409 },
      );
    }

    const created = await createBooking(d, { zone, additionalDayRate, org, conditionsId: conditions.id, staff, keyPickup: keyCheck.value });

    after(() => Promise.all([sendConfirmationFor(created.id, created.token), notifyStaff(created.id, { type: "new" })]));

    const pickupPlace = await getPickupPlace().catch(() => null);

    return NextResponse.json({
      reference: created.reference,
      amountDue: created.amountDue,
      category: created.category,
      customerCode: created.customerCode,
      isInvoicedOrg: created.isInvoicedOrg,
      startDate: d.startDate,
      endDate: d.endDate,
      pickupTime: d.pickupTime,
      returnTime: d.returnTime,
      keyPickup: keyCheck.value,
      destination: d.destination || TO_BE_CONFIRMED,
      detailsPending: pending,
      zoneName: created.zoneName,
      contactEmail: d.contactEmail,
      pickupPlace,
    });
  } catch (err) {
    if (isOverlapViolation(err)) {
      return NextResponse.json(
        {
          error: "Sorry, the bus was just booked by someone else for some of that time. Please go back and choose different dates.",
          code: "unavailable",
        },
        { status: 409 },
      );
    }
    console.error("Booking error:", err);
    return NextResponse.json({ error: "Something went wrong creating your booking. Please try again." }, { status: 500 });
  }
}
