"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { requireRole, COUNTER_ROLES } from "@/lib/auth";
import { recordPickup, recordReturn, markKeysBack } from "@/lib/queries/admin";
import { saveStaffDamagePhoto } from "@/lib/queries/trip";
import { readUploadedPhoto } from "@/lib/trip-photo";
import { sendTripLinkFor, notifyPickedUp, notifyDroppedOff } from "@/lib/notifications";
import { setNoSmartphone } from "@/lib/queries/no-smartphone";
import { isPaymentMethod } from "@/lib/payment";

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
  const licenceSighted = formData.get("licence_sighted") === "on";
  const keyHandedOver = formData.get("key_handed_over") === "on";
  // Only sent when the hirer still owes money (see PickupForm).
  const paidTicked = formData.get("paid") === "on";
  const method = formData.get("payment_method");
  // Set when WAW confirmed the pop-up: the previous hire's keys weren't ticked back.
  const prevKeysBack = (formData.get("prev_keys_back") as string | null) || null;

  if (!bookingId) return { error: "Missing booking." };
  if (!licenceSighted) return { error: "Check the driver's licence before handing over the key." };
  if (paidTicked && !isPaymentMethod(method)) return { error: "How did they pay? Choose cash, card or bank transfer." };
  if (!paidTicked && method) return { error: "Tick 'Paid' if the hirer has paid, or clear the payment type." };
  if (!keyHandedOver) return { error: "Tick 'Key handed over' once the key is with the driver." };

  if (prevKeysBack && prevKeysBack !== bookingId) {
    const prev = await markKeysBack(prevKeysBack, { userId: user.id, userLabel: user.displayName, onlyIfEnded: true });
    if (prev === "returned") after(() => notifyDroppedOff(prevKeysBack, "keys_back", user.displayName));
  }

  const result = await recordPickup(bookingId, {
    userId: user.id, userLabel: user.displayName, licenceSighted, keyHandedOver,
    paymentMethod: paidTicked && isPaymentMethod(method) ? method : null,
  });
  if (result === "details_pending") return { error: "Fill in the rest of this booking before handing over the key." };
  if (result === "unpaid") return { error: "This hirer must pay before getting the key. Take payment, then tick 'Paid'." };
  if (result === "not_confirmed") return { error: "This booking can't be picked up. It may be cancelled or already out." };

  // The hirer gets their pick-up link now they have the keys (not for no-smartphone bookings),
  // and the booking-notices address hears the bus is out.
  after(async () => {
    await sendTripLinkFor(bookingId);
    await notifyPickedUp(bookingId, user.displayName);
  });
  revalidateCounter();
  return { ok: true };
}

/** Admin fallback when a hirer skipped the drop-off photos. WAW tick "Keys back" instead (they never see the bus). */
export async function recordReturnAction(_prev: CounterState, formData: FormData): Promise<CounterState> {
  const user = await requireRole("admin");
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

  after(() => notifyDroppedOff(bookingId, "staff", user.displayName));
  revalidateCounter();
  return { ok: true };
}

/** WAW or admin: the keys are back through the key slot. Frees the bus if the hirer never recorded a drop-off. */
export async function keysBackAction(_prev: CounterState, formData: FormData): Promise<CounterState> {
  const user = await requireRole(...COUNTER_ROLES);
  const bookingId = formData.get("bookingId") as string;
  if (!bookingId) return { error: "Missing booking." };
  const result = await markKeysBack(bookingId, { userId: user.id, userLabel: user.displayName });
  if (result === "not_out") return { error: "Already ticked, or this booking was never picked up." };
  if (result === "returned") after(() => notifyDroppedOff(bookingId, "keys_back", user.displayName));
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
