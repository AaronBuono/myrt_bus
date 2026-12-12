"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { requireRole, COUNTER_ROLES } from "@/lib/auth";
import { recordPickup, recordReturn } from "@/lib/queries/admin";
import { isPaymentMethod } from "@/lib/payment";
import { setNoSmartphone } from "@/lib/queries/no-smartphone";
import { saveStaffDamagePhoto } from "@/lib/queries/trip";
import { readUploadedPhoto } from "@/lib/trip-photo";
import { sendTripLinkFor } from "@/lib/notifications";

export type CounterState = { ok?: boolean; error?: string } | null;

const MAX_PHOTO_BYTES = 4 * 1024 * 1024;

function parseOdometer(v: FormDataEntryValue | null): number | null {
  const n = Number(String(v ?? "").replace(/[\s,]/g, ""));
  return Number.isInteger(n) && n >= 0 && n < 10_000_000 ? n : null;
}

function revalidateCounter() {
  revalidatePath("/admin");
  revalidatePath("/coordinator");
}

export async function recordPickupAction(_prev: CounterState, formData: FormData): Promise<CounterState> {
  const user = await requireRole(...COUNTER_ROLES);
  const bookingId = formData.get("bookingId") as string;
  const odometerOut = parseOdometer(formData.get("odometer_out"));
  const licenceSighted = formData.get("licence_sighted") === "on";
  const keyHandedOver = formData.get("key_handed_over") === "on";
  // Only sent when the hirer still owes money (see PickupForm).
  const paidTicked = formData.get("paid") === "on";
  const method = formData.get("payment_method");

  if (!bookingId) return { error: "Missing booking." };
  if (!licenceSighted) return { error: "Check the driver's licence before handing over the key." };
  if (odometerOut === null) return { error: "Enter the odometer reading (whole kilometres)." };
  if (paidTicked && !isPaymentMethod(method)) return { error: "How did they pay? Choose cash, card or bank transfer." };
  if (!paidTicked && method) return { error: "Tick 'Paid' if the hirer has paid, or clear the payment type." };
  if (!keyHandedOver) return { error: "Tick 'Key handed over' once the key is with the driver." };

  const result = await recordPickup(bookingId, {
    userId: user.id, userLabel: user.displayName, odometerOut, licenceSighted, keyHandedOver,
    paymentMethod: paidTicked && isPaymentMethod(method) ? method : null,
  });
  if (result === "unpaid") return { error: "This hirer must pay before getting the key. Take payment, then tick 'Paid'." };
  if (result === "not_confirmed") return { error: "This booking can't be picked up. It may be cancelled or already out." };

  // The hirer gets their check-in link now they have the keys (not for no-smartphone bookings).
  after(() => sendTripLinkFor(bookingId));
  revalidateCounter();
  return { ok: true };
}

export async function recordReturnAction(_prev: CounterState, formData: FormData): Promise<CounterState> {
  const user = await requireRole(...COUNTER_ROLES);
  const bookingId = formData.get("bookingId") as string;
  const odometerIn = parseOdometer(formData.get("odometer_in"));
  const fuel = formData.get("fuel_full");
  const cleaned = formData.get("bus_cleaned");
  const damageNotes = ((formData.get("damage_notes") as string) || "").trim().slice(0, 2000) || null;
  const photo = formData.get("damage_photo");

  if (!bookingId) return { error: "Missing booking." };
  if (odometerIn === null) return { error: "Enter the odometer reading (whole kilometres)." };
  if (fuel !== "yes" && fuel !== "no") return { error: "Is the fuel tank full? Choose yes or no." };
  if (cleaned !== "yes" && cleaned !== "no") return { error: "Was the bus cleaned? Choose yes or no." };

  // Damage photos are staff-only: stored in the database and served to signed-in staff.
  let damagePhotoUrl: string | null = null;
  if (photo instanceof File && photo.size > 0) {
    if (photo.size > MAX_PHOTO_BYTES) return { error: "That photo is too large. Try again; it should shrink automatically." };
    const checked = await readUploadedPhoto(photo);
    if (!checked.ok) return { error: checked.error };
    try {
      const id = await saveStaffDamagePhoto(bookingId, checked.contentType, checked.data);
      damagePhotoUrl = `/api/staff/trip-photo/${id}`;
    } catch (err) {
      console.error("Damage photo save failed:", err);
      return { error: "The photo didn't save. Try again, or save without it and describe the damage in the notes." };
    }
  }

  const result = await recordReturn(bookingId, {
    userId: user.id,
    userLabel: user.displayName,
    odometerIn,
    fuelFull: fuel === "yes",
    busCleaned: cleaned === "yes",
    damageNotes,
    damagePhotoUrl,
  });
  if (result === "odometer") return { error: "The odometer reading is lower than when the bus went out. Check the number." };
  if (result === "not_out") return { error: "This booking isn't marked as picked up." };

  revalidateCounter();
  return { ok: true };
}

/** Admin and WAW: turn "No smartphone" on or off while the booking is still confirmed. Plain form POST. */
export async function setNoSmartphoneAction(formData: FormData) {
  const user = await requireRole(...COUNTER_ROLES);
  const bookingId = formData.get("bookingId") as string;
  if (!bookingId) return;
  await setNoSmartphone(bookingId, formData.get("value") === "on", { userId: user.id, label: user.displayName });
  revalidateCounter();
}
