// Block-out reasons and types, safe to import from client components (no database code).

import { fmtIsoDateLong, fmtIsoDateShort } from "@/lib/time";

export const BLOCKOUT_REASONS = {
  maintenance: "Maintenance / service",
  tyres: "Tyre change",
  repair: "Accident / in repair",
  other: "Other",
} as const;

export type BlockoutReason = keyof typeof BLOCKOUT_REASONS;

export function isBlockoutReason(v: unknown): v is BlockoutReason {
  return typeof v === "string" && Object.hasOwn(BLOCKOUT_REASONS, v);
}

export type Blockout = {
  id: string;
  startDate: string; // Melbourne date, inclusive
  endDate: string;   // Melbourne date, inclusive
  reason: BlockoutReason;
  notes: string | null;
  createdBy: string | null;
};

/** "Mon 5 Jan 2032" or "Mon 5 Jan 2032 to Wed 7 Jan 2032". */
export function blockoutDates(b: Pick<Blockout, "startDate" | "endDate">, long = false): string {
  const f = long ? fmtIsoDateLong : fmtIsoDateShort;
  return b.startDate === b.endDate ? f(b.startDate) : `${f(b.startDate)} to ${f(b.endDate)}`;
}
