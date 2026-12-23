"use client";

import { useActionState } from "react";
import { setBookingKeyAction } from "@/app/actions/keys";
import type { ActionState } from "@/app/actions/admin";
import { KEY_UNKNOWN, type BusKey } from "@/lib/keys";

/** Admin: correct which key a booking has. `keyIsOut` = not ticked back yet, so taking another hirer's key swaps them. */
export default function ChangeKeyForm({ bookingId, currentKeyId, keys, keyIsOut }: {
  bookingId: string; currentKeyId: string | null; keys: BusKey[]; keyIsOut: boolean;
}) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(setBookingKeyAction, null);
  const current = keys.find((k) => k.id === currentKeyId);
  const id = `change-key-${bookingId}`;
  return (
    <form action={formAction} className="space-y-2">
      <input type="hidden" name="bookingId" value={bookingId} />
      <label htmlFor={id} className="form-label">Change key</label>
      <div className="flex flex-wrap items-center gap-3">
        <select key={currentKeyId ?? KEY_UNKNOWN} id={id} name="key_id" defaultValue={currentKeyId ?? KEY_UNKNOWN} className="form-input w-auto max-w-full">
          {keys.map((k) => {
            const other = keyIsOut && k.holder && k.holder.bookingId !== bookingId ? k.holder : null;
            return (
              <option key={k.id} value={k.id}>
                {k.name}{!k.isActive ? " (not in use)" : k.keptWith ? ` (with ${k.keptWith})` : ""}
                {other ? ` (swap with ${other.reference}, which gets ${current?.name ?? "no key recorded"})` : ""}
              </option>
            );
          })}
          <option value={KEY_UNKNOWN}>Not recorded</option>
        </select>
        <button type="submit" disabled={pending} className="btn-secondary">{pending ? "Saving…" : "Save"}</button>
      </div>
      {state?.error && <p className="field-error" role="alert">{state.error}</p>}
      {state?.ok && <p className="text-[15px] font-semibold text-green-700" role="status">{state.message}</p>}
    </form>
  );
}
