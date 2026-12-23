// Shared by server queries and client forms: no DB imports here.

export type PaymentMethod = "cash" | "card" | "eft";
export const PAYMENT_METHODS: PaymentMethod[] = ["cash", "card", "eft"];
export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = { cash: "Cash", card: "Card", eft: "Bank transfer (EFT)" };

export function isPaymentMethod(v: unknown): v is PaymentMethod {
  return typeof v === "string" && (PAYMENT_METHODS as string[]).includes(v);
}

/** Stored as the destination and zone name of a WAW booking until they're filled in (details_pending). */
export const TO_BE_CONFIRMED = "To be confirmed";

/** A WAW booking with no zone yet: amount_due is a placeholder 0, so never show it as "nothing to pay". */
export function isAmountUnknown(b: Record<string, unknown>): boolean {
  return b.details_pending === true && b.zone_name === TO_BE_CONFIRMED && b.category !== "c";
}

/**
 * Whether the hirer pays at key pickup: Cat A or B (not C), not an invoiced organisation, something owing.
 * Mirrors the SQL in recordPickup (lib/queries/admin.ts); keep the two in step.
 */
export function isPayable(b: Record<string, unknown>): boolean {
  return b.category !== "c" && !b.is_invoiced_org && Number(b.amount_due) > 0;
}
