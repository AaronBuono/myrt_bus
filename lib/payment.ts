// Shared by server queries and client forms: no DB imports here.

export type PaymentMethod = "cash" | "card" | "eft";
export const PAYMENT_METHODS: PaymentMethod[] = ["cash", "card", "eft"];
export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = { cash: "Cash", card: "Card", eft: "Bank transfer (EFT)" };

export function isPaymentMethod(v: unknown): v is PaymentMethod {
  return typeof v === "string" && (PAYMENT_METHODS as string[]).includes(v);
}

/**
 * Whether the hirer pays at key pickup: Cat A or B (not C), not an invoiced organisation, something owing.
 * Mirrors the SQL in recordPickup (lib/queries/admin.ts); keep the two in step.
 */
export function isPayable(b: Record<string, unknown>): boolean {
  return b.category !== "c" && !b.is_invoiced_org && Number(b.amount_due) > 0;
}
