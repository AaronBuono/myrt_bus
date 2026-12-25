"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { requireRole, ROLE_LABELS, type UserRole } from "@/lib/auth";
import { z } from "zod";
import { createManageToken } from "@/lib/tokens";
import {
  updateZoneRates,
  publishNewConditions,
  updateSystemSettings,
  updateBankRecord,
  updateOpeningHour,
  upsertOrganisation,
  deleteOrganisation,
  setUserActive,
  updateStaffUser,
  staffEmailExists,
  createStaffInvite,
  renewStaffInvite,
  revokeStaffInvite,
  deleteStaffUser,
  markPaid,
  clearPaid,
  undoPickup,
  undoReturn,
} from "@/lib/queries/admin";
import { isPaymentMethod } from "@/lib/payment";
import { isCategory, normaliseCustomerCode, CUSTOMER_CODE } from "@/lib/category";
import { cancelBooking, modifyBookingDates, rotateManageToken } from "@/lib/queries/booking";
import { periodSchema, fieldErrors } from "@/lib/validation/booking";
import { isKeyConflict, isOverlapViolation } from "@/lib/reference";
import { getBookingInvoiceNumber } from "@/lib/queries/invoices";
import { logAudit } from "@/lib/audit";
import { keyShortage } from "@/lib/key-supply";
import { getKeySupply } from "@/lib/queries/keys";
import { sendStaffInvite } from "@/lib/email";
import { sendConfirmationFor, notifyCancelled, notifyStaff } from "@/lib/notifications";
import { SITE_URL } from "@/lib/site";

const inviteUrl = (token: string) => `${SITE_URL}/login?mode=signup&invite=${token}`;

function revalidateBookings() {
  revalidatePath("/admin");
  revalidatePath("/coordinator");
  revalidatePath("/waw");
}

// ── Bookings (admin override) ────────────────────────────────

export async function cancelBookingAction(formData: FormData) {
  const user = await requireRole("admin");
  const id = formData.get("bookingId") as string;
  if (!id) return;
  if (await getBookingInvoiceNumber(id)) return; // the page hides the button and says to cancel the invoice first
  const reason = ((formData.get("reason") as string) || "").trim() || "Cancelled by admin";
  const ok = await cancelBooking(id, user, { reason, allowPickedUp: true });
  if (ok && formData.get("notify") !== "false") {
    after(() => notifyCancelled(id, "staff"));
  }
  revalidateBookings();
}

/** A booking on a sent invoice changes only through that invoice, so the two never disagree. */
async function onInvoice(bookingId: string): Promise<ActionState> {
  const n = await getBookingInvoiceNumber(bookingId);
  return n ? { error: `This booking is on invoice ${n}. Change it on the Invoices tab.` } : null;
}

export type ActionState = { ok?: boolean; error?: string; message?: string; keyShortage?: boolean } | null;

export async function markPaidAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireRole("admin");
  const id = formData.get("bookingId") as string;
  const method = formData.get("payment_method");
  if (!id) return { error: "Missing booking" };
  if (!isPaymentMethod(method)) return { error: "Choose how they paid." };
  const blocked = await onInvoice(id);
  if (blocked) return blocked;
  const ok = await markPaid(id, { userId: user.id, userLabel: user.displayName, method });
  revalidateBookings();
  if (!ok) return { error: "Not saved: this booking is already paid or cancelled." };
  return { ok: true };
}

export async function clearPaidAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireRole("admin");
  const id = formData.get("bookingId") as string;
  if (!id) return { error: "Missing booking" };
  const blocked = await onInvoice(id);
  if (blocked) return blocked;
  const ok = await clearPaid(id, { userId: user.id, userLabel: user.displayName });
  revalidateBookings();
  if (!ok) return { error: "This booking isn't marked as paid." };
  return { ok: true };
}

export async function undoHandoverAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireRole("admin");
  const id = formData.get("bookingId") as string;
  const which = formData.get("which");
  if (!id || (which !== "pickup" && which !== "return")) return { error: "Missing booking" };
  const actor = { userId: user.id, userLabel: user.displayName };
  try {
    const ok = which === "pickup" ? await undoPickup(id, actor) : await undoReturn(id, actor);
    revalidateBookings();
    if (!ok) return { error: which === "pickup" ? "This booking isn't picked up." : "This booking isn't dropped off." };
    return { ok: true };
  } catch (err) {
    if (isKeyConflict(err)) return { error: "Can't undo: this booking's key has since gone out with another hirer. Change the key on one of them first." };
    if (isOverlapViolation(err)) return { error: "Can't undo: another booking now has these dates. Move or cancel it first." };
    throw err;
  }
}

export async function resendConfirmationAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireRole("admin");
  const id = formData.get("bookingId") as string;
  if (!id) return { error: "Missing booking" };

  // Only the token hash is stored, so resending means issuing a new link (the old one stops working).
  const token = await rotateManageToken(id);
  if (!token) return { error: "Only confirmed bookings can have their confirmation resent." };

  await logAudit({ actor: user, entityType: "booking", entityId: id, bookingId: id, action: "confirmation_resent" });
  const sent = await sendConfirmationFor(id, token);
  revalidateBookings();
  if (!sent) {
    return { error: "The email didn't send, and the old manage link no longer works. Check the email log, then try again." };
  }
  return { ok: true, message: "Confirmation sent with a new manage link. Any older link no longer works." };
}

export async function modifyBookingAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireRole("admin");
  const id = formData.get("bookingId") as string;
  const parsed = periodSchema.safeParse({
    startDate: formData.get("startDate"),
    endDate: formData.get("endDate"),
    pickupTime: formData.get("pickupTime"),
    returnTime: formData.get("returnTime"),
  });
  if (!id) return { error: "Missing booking" };
  if (!parsed.success) return { error: Object.values(fieldErrors(parsed.error))[0] };

  const blocked = await onInvoice(id);
  if (blocked) return blocked;

  const noKey = formData.get("keyShortageOk") === "on" ? null : keyShortage(await getKeySupply(id), parsed.data);
  if (noKey) return { error: noKey, keyShortage: true };

  let result;
  try {
    result = await modifyBookingDates(id, parsed.data, user);
  } catch (err) {
    if (isOverlapViolation(err)) return { error: "Those dates overlap another booking or a bus block-out." };
    throw err;
  }
  if (!result.ok) return { error: "Only confirmed bookings can have their dates changed." };

  const { bookingId, token } = result;
  if (formData.get("notify") !== "false") {
    after(() => Promise.all([
      sendConfirmationFor(bookingId, token, { isChange: true }),
      notifyStaff(bookingId, { type: "changed", by: "staff" }),
    ]));
  }
  revalidateBookings();
  redirect(`/admin?section=bookings&bookingId=${bookingId}`);
}

// ── Pricing & conditions ─────────────────────────────────────

export async function updateZoneRateAction(formData: FormData) {
  const user = await requireRole("admin");
  const zoneId = formData.get("zoneId") as string;
  const rateA = parseFloat(formData.get("rateA") as string);
  const rateB = parseFloat(formData.get("rateB") as string);
  if (!zoneId || [rateA, rateB].some((r) => isNaN(r) || r < 0)) return;
  await updateZoneRates(zoneId, { a: rateA, b: rateB }, user.id);
  await logAudit({ actor: user, entityType: "pricing_zone", entityId: zoneId, action: "rate_updated", details: { rate_a: rateA, rate_b: rateB } });
  revalidatePath("/admin");
}

export async function publishConditionsAction(formData: FormData) {
  const user = await requireRole("admin");
  const content = (formData.get("content") as string)?.trim();
  if (!content) return;
  const version = await publishNewConditions(content, user.id);
  await logAudit({ actor: user, entityType: "conditions", entityId: String(version), action: "published", details: { version } });
  revalidatePath("/admin");
}

// ── Settings ─────────────────────────────────────────────────

export async function updateSystemSettingsAction(formData: FormData) {
  const user = await requireRole("admin");
  const cutoff = parseInt(formData.get("self_cancel_cutoff_hours") as string);
  // Return window: both valid "HH:MM" and earliest before latest, otherwise left unchanged.
  const hhmm = (k: string) => ((formData.get(k) as string) ?? "").slice(0, 5);
  const [retFrom, retTo] = [hhmm("return_earliest"), hhmm("return_latest")];
  const returnOk = /^\d{2}:\d{2}$/.test(retFrom) && /^\d{2}:\d{2}$/.test(retTo) && retFrom < retTo;
  const data = {
    registeredName: (formData.get("registered_name") as string) || undefined,
    registrationNumber: (formData.get("registration_number") as string) || undefined,
    abn: (formData.get("abn") as string) || undefined,
    postalAddress: (formData.get("postal_address") as string) || undefined,
    treasurerName: (formData.get("treasurer_name") as string) || undefined,
    treasurerMobile: (formData.get("treasurer_mobile") as string) || undefined,
    emailReplyTo: (formData.get("email_reply_to") as string) || undefined,
    selfCancelCutoffHours: isNaN(cutoff) || cutoff < 0 ? undefined : cutoff,
    adminNotifyEmail: ((formData.get("admin_notify_email") as string) || "").trim() || undefined,
    returnEarliest: returnOk ? retFrom : undefined,
    returnLatest: returnOk ? retTo : undefined,
  };
  await updateSystemSettings(data);
  await logAudit({ actor: user, entityType: "settings", action: "updated", details: data });
  revalidatePath("/admin");
}

export async function updateBankAction(formData: FormData) {
  const user = await requireRole("admin");
  const bankId = formData.get("bankId") as string;
  if (!bankId) return;
  const data = {
    bankName: (formData.get("bank_name") as string) || undefined,
    streetAddress: (formData.get("street_address") as string) || undefined,
    phone: (formData.get("phone") as string) || undefined,
    bsb: (formData.get("bsb") as string) || undefined,
    accountNumber: (formData.get("account_number") as string) || undefined,
  };
  await updateBankRecord(bankId, data);
  await logAudit({
    actor: user, entityType: "bank", entityId: bankId, action: "updated",
    // Record which fields changed, not the account details themselves.
    details: { fields: Object.entries(data).filter(([, v]) => v !== undefined).map(([k]) => k) },
  });
  revalidatePath("/admin");
  revalidatePath("/waw");
}

export async function updateOpeningHourAction(formData: FormData) {
  const user = await requireRole("admin");
  const bankId = formData.get("bankId") as string;
  const dayOfWeek = parseInt(formData.get("day_of_week") as string);
  const isOpen = formData.get("is_open") === "true";
  const openTime = (formData.get("opening_time") as string) || null;
  const closeTime = (formData.get("closing_time") as string) || null;
  if (!bankId || isNaN(dayOfWeek)) return;
  await updateOpeningHour(bankId, dayOfWeek, isOpen, openTime, closeTime);
  await logAudit({
    actor: user, entityType: "opening_hours", entityId: `${bankId}:${dayOfWeek}`, action: "updated",
    details: { dayOfWeek, isOpen, openTime, closeTime },
  });
  revalidatePath("/admin");
  revalidatePath("/");
}

// ── Organisations ────────────────────────────────────────────

export async function upsertOrgAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireRole("admin");
  const id = (formData.get("id") as string) || undefined;
  const category = formData.get("category");
  if (!isCategory(category)) return { error: "Choose a category." };
  const customerCode = normaliseCustomerCode((formData.get("customer_code") as string) ?? "") || null;
  if (customerCode && !CUSTOMER_CODE.test(customerCode)) {
    return { error: "Customer code: 2 to 20 letters, numbers or hyphens." };
  }
  if (category !== "b" && !customerCode) {
    return { error: `A Cat ${category.toUpperCase()} organisation needs a customer code: its rate only applies when the code is entered.` };
  }
  const data = {
    id,
    name: ((formData.get("name") as string) ?? "").trim(),
    category,
    customerCode,
    authorisedContact: formData.get("authorised_contact") as string,
    contactPhone: formData.get("contact_phone") as string,
    contactEmail: formData.get("contact_email") as string,
    invoicingFrequency: (formData.get("invoicing_frequency") as string) || null,
    hasPublicLiability: formData.get("has_public_liability") === "true",
    insurerName: (formData.get("insurer_name") as string) || null,
    policyNumber: (formData.get("policy_number") as string) || null,
    policyExpiryDate: (formData.get("policy_expiry_date") as string) || null,
    notes: (formData.get("notes") as string) || null,
  };
  if (!data.name) return { error: "Organisation name is required." };
  try {
    await upsertOrganisation(data);
  } catch (e) {
    // 23505 = unique violation: only the customer code is unique.
    if ((e as { code?: string })?.code === "23505") {
      return { error: `Customer code ${customerCode} is already used by another organisation.` };
    }
    throw e;
  }
  await logAudit({ actor: user, entityType: "organisation", entityId: id ?? null, action: id ? "updated" : "created", details: data });
  redirect("/admin?section=orgs");
}

export async function deleteOrgAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireRole("admin");
  const id = formData.get("id") as string;
  if (!id) return { error: "Missing organisation." };
  try {
    await deleteOrganisation(id);
  } catch (e) {
    // 23503 = foreign key violation: bookings (or flags/invoices) still point at this org.
    if ((e as { code?: string })?.code === "23503") {
      return { error: "Can't delete: bookings are linked to this organisation." };
    }
    throw e;
  }
  await logAudit({ actor: user, entityType: "organisation", entityId: id, action: "deleted" });
  revalidatePath("/admin");
  return { ok: true };
}

// ── Staff ────────────────────────────────────────────────────

export async function toggleUserActiveAction(formData: FormData) {
  const user = await requireRole("admin");
  const userId = formData.get("userId") as string;
  const isActive = formData.get("isActive") === "true";
  if (!userId) return;
  await setUserActive(userId, isActive);
  await logAudit({ actor: user, entityType: "user", entityId: userId, action: isActive ? "activated" : "deactivated" });
  revalidatePath("/admin");
}

export async function updateStaffUserAction(formData: FormData) {
  const user = await requireRole("admin");
  const userId = formData.get("userId") as string;
  if (!userId) return;
  const data = {
    displayName: (formData.get("display_name") as string) || undefined,
    email: (formData.get("email") as string) || undefined,
    role: (formData.get("role") as string) || undefined,
  };
  await updateStaffUser(userId, data);
  await logAudit({ actor: user, entityType: "user", entityId: userId, action: "updated", details: data });
  redirect("/admin?section=staff");
}

export async function deleteStaffUserAction(formData: FormData) {
  const user = await requireRole("admin");
  const userId = String(formData.get("userId") ?? "");
  if (!userId) return;
  if (userId === user.id) redirect("/admin?section=staff&invite=self");
  let email: string | null;
  try {
    email = await deleteStaffUser(userId);
  } catch (err) {
    if ((err as { code?: string }).code === "23503") redirect("/admin?section=staff&invite=in_use");
    throw err;
  }
  if (email) await logAudit({ actor: user, entityType: "user", entityId: userId, action: "deleted", details: { email } });
  redirect("/admin?section=staff&invite=deleted");
}

export async function inviteStaffAction(formData: FormData) {
  const user = await requireRole("admin");
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const displayName = String(formData.get("display_name") ?? "").trim();
  const role = String(formData.get("role") ?? "") as UserRole;
  if (!displayName || !z.email().safeParse(email).success || !(role in ROLE_LABELS)) {
    redirect("/admin?section=staff&create=1&invite=invalid");
  }
  if (await staffEmailExists(email)) redirect("/admin?section=staff&create=1&invite=exists");

  const { token, hash } = createManageToken();
  const inviteId = await createStaffInvite({ email, displayName, role, tokenHash: hash, invitedByUserId: user.id });
  await logAudit({ actor: user, entityType: "staff_invite", entityId: inviteId, action: "created", details: { email, displayName, role } });
  const sent = await sendStaffInvite({ to: email, name: displayName, roleLabel: ROLE_LABELS[role], inviteUrl: inviteUrl(token) })
    .then(() => true, (e) => { console.error(e); return false; });
  redirect(`/admin?section=staff&invite=${sent ? "sent" : "email_failed"}`);
}

export async function resendStaffInviteAction(formData: FormData) {
  const user = await requireRole("admin");
  const id = String(formData.get("inviteId") ?? "");
  const { token, hash } = createManageToken();
  const invite = id ? await renewStaffInvite(id, hash) : null;
  if (!invite) redirect("/admin?section=staff");
  await logAudit({ actor: user, entityType: "staff_invite", entityId: id, action: "resent" });
  const sent = await sendStaffInvite({
    to: invite.email as string, name: invite.display_name as string,
    roleLabel: ROLE_LABELS[invite.role as UserRole], inviteUrl: inviteUrl(token),
  }).then(() => true, (e) => { console.error(e); return false; });
  redirect(`/admin?section=staff&invite=${sent ? "sent" : "email_failed"}`);
}

export async function revokeStaffInviteAction(formData: FormData) {
  const user = await requireRole("admin");
  const id = String(formData.get("inviteId") ?? "");
  if (!id) return;
  await revokeStaffInvite(id);
  await logAudit({ actor: user, entityType: "staff_invite", entityId: id, action: "revoked" });
  revalidatePath("/admin");
}
