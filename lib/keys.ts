// Bus key types and rules, safe to import from client components (no database code).

import { keyCollection, type HireWindows } from "@/lib/hours";

/** Sent by the handover form when WAW can't tell which key it is (no tag yet). Stored as NULL. */
export const KEY_UNKNOWN = "unknown";

/**
 * Who has a key:
 *   on_hire      the hire hasn't reached its return time
 *   overdue      the return time has passed and nobody recorded a drop-off
 *   dropped_off  the bus is back, but nobody has ticked the key back from the key slot
 *   cancelled    the booking was cancelled after the key went out
 */
export type HolderState = "on_hire" | "overdue" | "dropped_off" | "cancelled";

export type KeyHolder = {
  bookingId: string; reference: string; contact: string | null; phone: string | null;
  collectedAt: string; returnAt: string; state: HolderState;
};

export type BusKey = {
  id: string; name: string; notes: string | null; isActive: boolean;
  /** Who has it when it isn't at WAW or out with a hirer, e.g. "Lions Club". Null = kept at WAW. */
  keptWith: string | null;
  holder: KeyHolder | null;
};

/** WAW can hand out a key that's in use and kept at WAW. Only these count towards the booking limit. */
export function isAtWaw(k: Pick<BusKey, "isActive" | "keptWith">): boolean {
  return k.isActive && !k.keptWith;
}

/** What the handover form shows for each key. `heldBy.live` = still on hire, so it can't be the key in WAW's hand. */
export type KeyChoice = {
  id: string; name: string;
  heldBy: { bookingId: string; reference: string; contact: string | null; until: string; live: boolean } | null;
};

export function holderState(status: string, returnAt: Date, now: Date = new Date()): HolderState {
  if (status === "cancelled") return "cancelled";
  if (status === "returned") return "dropped_off";
  return returnAt > now ? "on_hire" : "overdue";
}

/**
 * The Melbourne day a hirer gets the key from WAW: the day it was handed over once that's
 * recorded, else the time they chose, else worked out from WAW's opening hours.
 */
export function keyDay(
  w: HireWindows,
  b: { collectedDay: string | null; keyPickup: string | null; startDay: string; pickupTime: string },
): string {
  if (b.collectedDay) return b.collectedDay;
  if (b.keyPickup) return b.keyPickup.slice(0, 10);
  return keyCollection(w, b.startDay, b.pickupTime)?.date ?? b.startDay;
}
