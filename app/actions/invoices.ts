"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { sendInvoice } from "@/lib/email";
import { isValidAbn, missingInvoiceSettings, type InvoiceSettings } from "@/lib/invoice";
import { renderInvoicePdf } from "@/lib/invoice-pdf";
import { isPaymentMethod } from "@/lib/payment";
import {
  cancelInvoice, clearInvoicePaid, finaliseInvoice, getInvoice, getInvoicePdf, getInvoiceSettings,
  markInvoiceEmailed, markInvoicePaid, saveInvoicePdf, saveInvoiceSettings, syncInvoiceDrafts,
} from "@/lib/queries/invoices";
import { todayInMelbourne } from "@/lib/time";
import type { ActionState } from "@/app/actions/admin";

const text = (fd: FormData, k: string) => ((fd.get(k) as string | null) ?? "").trim();

function refresh() {
  revalidatePath("/admin");
  revalidatePath("/coordinator");
}

/** Emails a finalised invoice. The PDF is drawn once and kept, so a second send is the same document. */
async function emailInvoice(id: string): Promise<ActionState> {
  const [invoice, settings] = await Promise.all([getInvoice(id), getInvoiceSettings()]);
  if (!invoice?.number || !invoice.dueDate) return { error: "Invoice not found." };
  try {
    let pdf = await getInvoicePdf(id);
    if (!pdf) {
      pdf = Buffer.from(await renderInvoicePdf(invoice, settings));
      await saveInvoicePdf(id, pdf);
    }
    await sendInvoice({
      invoiceId: id, number: invoice.number, to: invoice.email, contact: invoice.contact, organisation: invoice.organisation,
      total: invoice.total, dueDate: invoice.dueDate, hires: invoice.lines.length, pdf,
      accountName: settings.accountName, bsb: settings.bsb, accountNumber: settings.accountNumber,
    });
    await markInvoiceEmailed(id);
    return { ok: true, message: `${invoice.number} sent to ${invoice.email}.` };
  } catch (err) {
    console.error("Invoice email failed:", err);
    return { error: `${invoice.number} was made, but the email didn't go. Press "Email it again".` };
  }
}

export async function sendInvoiceAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireRole("admin");
  const id = text(fd, "id");
  const [invoice, settings] = await Promise.all([getInvoice(id), getInvoiceSettings()]);
  if (!invoice) return { error: "Invoice not found." };
  const missing = missingInvoiceSettings(settings);
  if (missing.length) return { error: `Not sent. Still needed: ${missing.join(", ")}.` };
  if (!invoice.email) return { error: `Not sent. Add an email for ${invoice.organisation} in Settings, Organisations.` };

  await syncInvoiceDrafts();
  const ok = await finaliseInvoice(id, {
    count: Number(text(fd, "count")), total: Number(text(fd, "total")), poNumber: text(fd, "po_number").slice(0, 60) || null,
    today: todayInMelbourne(), dueDays: settings.dueDays, userId: user.id, userLabel: user.displayName,
  });
  const result = ok ? await emailInvoice(id) : { error: "Not sent: this draft has changed since you opened the page. Check it again." };
  refresh();
  return result;
}

export async function resendInvoiceAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireRole("admin");
  const id = text(fd, "id");
  const invoice = await getInvoice(id);
  if (!invoice || invoice.status !== "sent" || invoice.cancelledAt) return { error: "Only a sent, unpaid invoice can be emailed again." };
  const result = await emailInvoice(id);
  if (result?.ok) await logAudit({ actor: user, entityType: "invoice", entityId: id, action: "resent", details: { number: invoice.number } });
  refresh();
  return result;
}

export async function markInvoicePaidAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireRole("admin");
  const method = fd.get("payment_method");
  if (!isPaymentMethod(method)) return { error: "Choose how they paid." };
  const ok = await markInvoicePaid(text(fd, "id"), { userId: user.id, userLabel: user.displayName, method });
  refresh();
  return ok ? { ok: true } : { error: "Not saved: this invoice is already paid or cancelled." };
}

export async function clearInvoicePaidAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireRole("admin");
  const ok = await clearInvoicePaid(text(fd, "id"), { userId: user.id, userLabel: user.displayName });
  refresh();
  return ok ? { ok: true } : { error: "This invoice isn't marked as paid." };
}

export async function cancelInvoiceAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireRole("admin");
  const reason = text(fd, "reason");
  if (!reason) return { error: "Say why, for the record." };
  const ok = await cancelInvoice(text(fd, "id"), { userId: user.id, userLabel: user.displayName, reason });
  if (ok) await syncInvoiceDrafts(); // the hires go straight onto a new draft
  refresh();
  return ok ? { ok: true } : { error: "Only a sent, unpaid invoice can be cancelled." };
}

export async function saveInvoiceSettingsAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireRole("admin");
  const gst = text(fd, "gst_registered");
  const data: InvoiceSettings = {
    registeredName: text(fd, "registered_name"), abn: text(fd, "abn"), postalAddress: text(fd, "postal_address"),
    treasurerName: text(fd, "treasurer_name"), treasurerMobile: text(fd, "treasurer_mobile"),
    accountName: text(fd, "account_name"), bsb: text(fd, "bsb"), accountNumber: text(fd, "account_number"),
    dueDays: Number(text(fd, "due_days")), gstRegistered: gst === "yes" ? true : gst === "no" ? false : null,
  };
  if (data.abn && !isValidAbn(data.abn)) return { error: "That ABN isn't valid. Check the 11 digits." };
  if (data.bsb && !/^\d{3}[- ]?\d{3}$/.test(data.bsb)) return { error: "A BSB is 6 digits." };
  if (!Number.isInteger(data.dueDays) || data.dueDays < 1 || data.dueDays > 90) return { error: "Days to pay: 1 to 90." };
  await saveInvoiceSettings(data);
  // Which fields are filled in, not the account details themselves.
  await logAudit({ actor: user, entityType: "settings", action: "updated", details: { invoice_fields: Object.entries(data).filter(([, v]) => v !== "" && v !== null).map(([k]) => k) } });
  refresh();
  return { ok: true, message: "Saved." };
}
