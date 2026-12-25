// Invoices for organisations: shared by server and client code, no DB imports here.

export interface InvoiceSettings {
  registeredName: string;
  abn: string;
  postalAddress: string;
  treasurerName: string;
  treasurerMobile: string;
  accountName: string;
  bsb: string;
  accountNumber: string;
  dueDays: number;
  /** null = nobody has answered yet */
  gstRegistered: boolean | null;
}

export interface InvoiceLine {
  bookingId: string;
  reference: string;
  startDate: string;  // YYYY-MM-DD
  endDate: string;
  bookedBy: string;
  destination: string;
  days: number;
  ratePerDay: number;
  total: number;
}

export type InvoiceState = "draft" | "sent" | "overdue" | "paid" | "cancelled";

/** An ABN is 11 digits that pass a mod-89 check (ATO), so a mistyped one is caught before it's printed. */
export function isValidAbn(v: string): boolean {
  const d = v.replace(/\s/g, "");
  if (!/^\d{11}$/.test(d)) return false;
  const weights = [10, 1, 3, 5, 7, 9, 11, 13, 15, 17, 19];
  const sum = weights.reduce((t, w, i) => t + w * (Number(d[i]) - (i === 0 ? 1 : 0)), 0);
  return sum % 89 === 0;
}

export function formatAbn(v: string): string {
  const d = v.replace(/\s/g, "");
  return d.length === 11 ? `${d.slice(0, 2)} ${d.slice(2, 5)} ${d.slice(5, 8)} ${d.slice(8)}` : v;
}

/** What still has to be filled in before any invoice can go out. Empty = ready. */
export function missingInvoiceSettings(s: InvoiceSettings): string[] {
  const missing: string[] = [];
  if (!s.registeredName) missing.push("the club's registered name");
  if (!s.abn) missing.push("the ABN");
  else if (!isValidAbn(s.abn)) missing.push("a valid ABN (the one saved isn't)");
  if (!s.postalAddress) missing.push("the postal address");
  if (!s.accountName || !s.bsb || !s.accountNumber) missing.push("the bank account to pay into");
  if (s.gstRegistered === null) missing.push("whether the club is registered for GST");
  // A GST-registered club must issue tax invoices showing GST, which this layout doesn't do.
  if (s.gstRegistered === true) missing.push("a tax invoice layout: the portal can't send invoices for a GST-registered club yet");
  return missing;
}

export function invoiceState(i: { status: string; cancelledAt: unknown; dueDate: string | null }, today: string): InvoiceState {
  if (i.cancelledAt) return "cancelled";
  if (i.status === "draft" || i.status === "paid") return i.status;
  return i.dueDate && i.dueDate < today ? "overdue" : "sent";
}

export function money(n: number): string {
  return `$${n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`;
}
