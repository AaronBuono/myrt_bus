"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth";
import type { ActionState } from "@/app/actions/admin";
import { getKeys, saveKey, setBookingKey } from "@/lib/queries/keys";
import { KEY_UNKNOWN } from "@/lib/keys";

const UUID = /^[0-9a-f-]{36}$/i;

function revalidateKeys() {
  revalidatePath("/admin");
  revalidatePath("/coordinator");
}

/** Admin: add a key (no id) or edit one. */
export async function saveKeyAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireRole("admin");
  const id = (formData.get("id") as string | null) || null;
  const name = ((formData.get("name") as string | null) ?? "").trim().replace(/\s+/g, " ").slice(0, 40);
  const notes = ((formData.get("notes") as string | null) ?? "").trim().slice(0, 500) || null;
  const keptWith = ((formData.get("kept_with") as string | null) ?? "").trim().replace(/\s+/g, " ").slice(0, 60) || null;
  if (id && !UUID.test(id)) return { error: "That key wasn't found. Refresh and try again." };
  if (!name) return { error: "Give the key a name, like Key 3." };

  const result = await saveKey(
    { id, name, notes, isActive: id ? formData.get("is_active") === "on" : true, keptWith },
    { userId: user.id, userLabel: user.displayName },
  );
  if (result === "duplicate") return { error: `There's already a key called ${name}.` };
  if (result === "not_found") return { error: "That key wasn't found. Refresh and try again." };
  revalidateKeys();
  if (id) redirect("/admin?section=assets");
  return { ok: true, message: `${name} added.` };
}

/** Admin: correct which key a booking has. Swaps with the other booking when the key is out with someone else. */
export async function setBookingKeyAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireRole("admin");
  const bookingId = formData.get("bookingId") as string;
  const choice = formData.get("key_id") as string;
  if (!UUID.test(bookingId ?? "")) return { error: "Missing booking." };
  if (!choice) return { error: "Choose a key." };
  const keyId = choice === KEY_UNKNOWN ? null : choice;
  if (keyId && !(await getKeys()).some((k) => k.id === keyId)) return { error: "That key wasn't found. Refresh and try again." };

  const changed = await setBookingKey(bookingId, keyId, { userId: user.id, userLabel: user.displayName });
  if (!changed) return { error: "Nothing changed. It may already have that key." };
  revalidateKeys();
  return { ok: true, message: "Key changed." };
}
