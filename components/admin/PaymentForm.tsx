"use client";

import { useActionState } from "react";
import { markPaidAction, clearPaidAction, type ActionState } from "@/app/actions/admin";
import { PAYMENT_METHODS, PAYMENT_METHOD_LABELS } from "@/lib/payment";

/** Admin: mark a booking paid (e.g. a bank transfer before pickup, an invoice weeks later), or undo a mistaken tick. */
export default function PaymentForm({ bookingId, paid }: { bookingId: string; paid: boolean }) {
  const [markState, markAction, marking] = useActionState<ActionState, FormData>(markPaidAction, null);
  const [clearState, clearAction, clearing] = useActionState<ActionState, FormData>(clearPaidAction, null);

  if (paid) {
    return (
      <form
        action={clearAction}
        onSubmit={(e) => { if (!window.confirm("Mark this booking as NOT paid?")) e.preventDefault(); }}
        className="flex flex-wrap items-center gap-2 py-2.5"
      >
        <input type="hidden" name="bookingId" value={bookingId} />
        <button type="submit" disabled={clearing} className="btn-secondary text-sm disabled:opacity-40">
          {clearing ? "Saving…" : "Undo paid"}
        </button>
        {clearState?.error && <span className="text-sm font-semibold text-red-700">{clearState.error}</span>}
      </form>
    );
  }

  return (
    <form action={markAction} className="flex flex-wrap items-center gap-3 py-2.5">
      <input type="hidden" name="bookingId" value={bookingId} />
      <label htmlFor={`pm-${bookingId}`} className="text-sm font-semibold">Paid by</label>
      <select id={`pm-${bookingId}`} name="payment_method" defaultValue="" className="form-input w-auto">
        <option value="" disabled>Choose…</option>
        {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{PAYMENT_METHOD_LABELS[m]}</option>)}
      </select>
      <button type="submit" disabled={marking} className="btn-primary text-sm disabled:opacity-40">
        {marking ? "Saving…" : "Mark paid"}
      </button>
      {markState?.error && <span className="text-sm font-semibold text-red-700">{markState.error}</span>}
    </form>
  );
}
