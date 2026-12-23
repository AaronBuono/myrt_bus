"use client";

import Link from "next/link";
import { useActionState } from "react";
import { saveKeyAction } from "@/app/actions/keys";
import type { ActionState } from "@/app/actions/admin";
import type { BusKey } from "@/lib/keys";

/** Admin: add a key, or edit one when `busKey` is given. */
export default function KeyForm({ busKey }: { busKey?: BusKey }) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(saveKeyAction, null);
  const uid = busKey?.id ?? "new";
  return (
    <form action={formAction} className="space-y-4">
      {busKey && <input type="hidden" name="id" value={busKey.id} />}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor={`key-name-${uid}`} className="form-label">Name on the tag</label>
          <input id={`key-name-${uid}`} name="name" required maxLength={40} defaultValue={busKey?.name ?? ""} placeholder="Key 3" className="form-input" />
        </div>
        <div>
          <label htmlFor={`key-notes-${uid}`} className="form-label">Notes (optional)</label>
          <input id={`key-notes-${uid}`} name="notes" maxLength={500} defaultValue={busKey?.notes ?? ""} placeholder="Red tag, spare from the dealer" className="form-input" />
        </div>
      </div>
      <div>
        <label htmlFor={`key-kept-${uid}`} className="form-label">Who has it, if it isn&apos;t at WAW?</label>
        <input id={`key-kept-${uid}`} name="kept_with" maxLength={60} defaultValue={busKey?.keptWith ?? ""} placeholder="Lions Club" aria-describedby={`key-kept-hint-${uid}`} className="form-input" />
        <p id={`key-kept-hint-${uid}`} className="mt-1 text-[15px] text-[#5E6470]">Leave this blank when the key is at WAW. WAW can only hand out keys that are at WAW.</p>
      </div>
      {busKey && (
        <label className="flex items-start gap-3 text-[15px]">
          <input type="checkbox" name="is_active" defaultChecked={busKey.isActive} className="form-checkbox" />
          <span>In use. Untick if it&apos;s lost or retired: WAW can&apos;t choose it any more, and old bookings keep it.</span>
        </label>
      )}
      {state?.error && <p className="field-error" role="alert">{state.error}</p>}
      {state?.ok && <p className="text-[15px] font-semibold text-green-700" role="status">{state.message}</p>}
      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending} className="btn-primary">{pending ? "Saving…" : busKey ? "Save key" : "Add key"}</button>
        {busKey && <Link href="/admin?section=assets" className="btn-secondary">Cancel</Link>}
      </div>
    </form>
  );
}
