"use client";

import { useActionState } from "react";
import { undoHandoverAction, type ActionState } from "@/app/actions/admin";

/** Admin fallback for a pickup or return recorded by mistake. */
export default function UndoHandoverBtn({ bookingId, which }: { bookingId: string; which: "pickup" | "return" }) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(undoHandoverAction, null);
  const label = which === "pickup" ? "Undo pick-up" : "Undo drop-off";
  const question = which === "pickup"
    ? "Undo the pickup? The booking goes back to Confirmed. Payment stays as it is."
    : "Undo the drop-off? The booking goes back to Picked up.";
  return (
    <form
      action={formAction}
      onSubmit={(e) => { if (!window.confirm(question)) e.preventDefault(); }}
      className="flex flex-wrap items-center gap-2"
    >
      <input type="hidden" name="bookingId" value={bookingId} />
      <input type="hidden" name="which" value={which} />
      <button type="submit" disabled={pending} className="btn-secondary text-sm disabled:opacity-40">
        {pending ? "Saving…" : label}
      </button>
      {state?.error && <span className="text-sm font-semibold text-red-700">{state.error}</span>}
    </form>
  );
}
