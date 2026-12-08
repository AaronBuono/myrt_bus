"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { isOverlapViolation } from "@/lib/reference";
import { fmtDateTime } from "@/lib/time";
import type { ActionState } from "@/app/actions/admin";
import {
  updateBusDetails,
  createBlockout,
  updateBlockout,
  deleteBlockout,
  getBookingsClashingWith,
} from "@/lib/queries/bus";
import { isBlockoutReason, type BlockoutReason } from "@/lib/bus";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function text(formData: FormData, key: string, max = 500): string | null {
  const v = ((formData.get(key) as string | null) ?? "").trim();
  return v ? v.slice(0, max) : null;
}

function isoDate(formData: FormData, key: string): string | null {
  const v = text(formData, key, 10);
  return v && ISO_DATE.test(v) ? v : null;
}

function revalidateBus() {
  revalidatePath("/admin");
  revalidatePath("/coordinator");
}

export async function updateBusDetailsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireRole("admin");
  const yearRaw = text(formData, "year", 4);
  const year = yearRaw ? Number(yearRaw) : null;
  if (year !== null && (!Number.isInteger(year) || year < 1950 || year > 2100)) return { error: "Year should be four digits, like 2019." };

  const data = {
    make: text(formData, "make", 80),
    model: text(formData, "model", 80),
    year,
    rego: text(formData, "rego", 20)?.toUpperCase() ?? null,
    fleetNumber: text(formData, "fleetNumber", 40),
    notes: text(formData, "notes", 2000),
    lastServiceDate: isoDate(formData, "lastServiceDate"),
    lastServiceNotes: text(formData, "lastServiceNotes", 2000),
    lastTyreDate: isoDate(formData, "lastTyreDate"),
    lastTyreNotes: text(formData, "lastTyreNotes", 2000),
  };
  await updateBusDetails(data, user.id);
  await logAudit({ actor: user, entityType: "bus", entityId: "1", action: "updated", details: data });
  revalidateBus();
  return { ok: true, message: "Bus details saved." };
}

function blockoutInput(formData: FormData): { error: string } | { data: { startDate: string; endDate: string; reason: BlockoutReason; notes: string | null } } {
  const startDate = isoDate(formData, "startDate");
  const endDate = isoDate(formData, "endDate") ?? startDate;
  const reason = formData.get("reason");
  if (!startDate || !endDate) return { error: "Choose the first day the bus is off the road." };
  if (endDate < startDate) return { error: "The last day can't be before the first day." };
  if (!isBlockoutReason(reason)) return { error: "Choose a reason." };
  return { data: { startDate, endDate, reason, notes: text(formData, "notes", 1000) } };
}

async function clashMessage(startDate: string, endDate: string): Promise<string> {
  const clashes = await getBookingsClashingWith(startDate, endDate);
  if (clashes.length === 0) return "A booking has the bus on those dates. Refresh and try again.";
  const list = clashes
    .map((b) => `${b.reference as string} (${b.booker_name as string}, ${fmtDateTime(b.pickup_at)} to ${fmtDateTime(b.return_at)})`)
    .join("; ");
  return `The bus is booked during those dates: ${list}. Cancel or move ${clashes.length === 1 ? "that booking" : "those bookings"} first (the hirer is emailed), then block the bus out.`;
}

export async function saveBlockoutAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireRole("admin");
  const id = text(formData, "id", 64);
  const parsed = blockoutInput(formData);
  if ("error" in parsed) return { error: parsed.error };
  const d = parsed.data;

  try {
    if (id) {
      const found = await updateBlockout(id, d);
      if (!found) return { error: "That block-out has been removed." };
      await logAudit({ actor: user, entityType: "bus_blockout", entityId: id, action: "updated", details: d });
    } else {
      const newId = await createBlockout(d, user.id);
      await logAudit({ actor: user, entityType: "bus_blockout", entityId: newId, action: "created", details: d });
    }
  } catch (err) {
    if (isOverlapViolation(err)) return { error: await clashMessage(d.startDate, d.endDate) };
    throw err;
  }
  revalidateBus();
  redirect("/admin?section=bus");
}

export async function deleteBlockoutAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireRole("admin");
  const id = text(formData, "id", 64);
  if (!id) return { error: "Missing block-out" };
  const removed = await deleteBlockout(id);
  if (removed) {
    await logAudit({ actor: user, entityType: "bus_blockout", entityId: id, action: "deleted", details: { ...removed } });
  }
  revalidateBus();
  return { ok: true };
}
