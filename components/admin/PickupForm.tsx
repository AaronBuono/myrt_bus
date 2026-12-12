"use client";

import { useActionState, useState } from "react";
import { recordPickupAction, type CounterState } from "@/app/actions/counter";
import { PAYMENT_METHODS, PAYMENT_METHOD_LABELS } from "@/lib/payment";

function fmtAUD(n: number) {
  return new Intl.NumberFormat("en-AU", { style: "currency", currency: "AUD" }).format(n);
}

/** `owing` = amount the hirer must pay before getting the key (null when nothing is owed at pickup). */
export default function PickupForm({ bookingId, owing }: { bookingId: string; owing: number | null }) {
  const [state, formAction, pending] = useActionState<CounterState, FormData>(recordPickupAction, null);
  const [paid, setPaid] = useState(false);

  if (state?.ok) {
    return <p className="counter-ok">✓ Pickup recorded</p>;
  }

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="bookingId" value={bookingId} />
      <label className="counter-check">
        <input type="checkbox" name="licence_sighted" className="form-checkbox" />
        <span>I have seen the driver&apos;s licence and it matches the booking</span>
      </label>
      {owing !== null && (
        <fieldset className="space-y-3 rounded-lg border border-[#DDE1EA] bg-white p-3">
          <label className="counter-check">
            <input type="checkbox" name="paid" className="form-checkbox" checked={paid} onChange={(e) => setPaid(e.target.checked)} />
            <span>Paid {fmtAUD(owing)}</span>
          </label>
          {paid && (
            <div>
              <p className="field-label">How did they pay?</p>
              <div className="flex flex-wrap gap-x-5 gap-y-2">
                {PAYMENT_METHODS.map((m) => (
                  <label key={m} className="flex items-center gap-2 text-base">
                    <input type="radio" name="payment_method" value={m} className="h-5 w-5" />
                    {PAYMENT_METHOD_LABELS[m]}
                  </label>
                ))}
              </div>
            </div>
          )}
          {!paid && <p className="text-[15px] text-[#5E6470]">The key can&apos;t be handed over until this is paid.</p>}
        </fieldset>
      )}
      <div>
        <label htmlFor={`odo-out-${bookingId}`} className="field-label">Odometer out (km)</label>
        <input id={`odo-out-${bookingId}`} name="odometer_out" inputMode="numeric" pattern="[0-9 ,]*" autoComplete="off" className="form-input form-input-lg" />
      </div>
      <label className="counter-check">
        <input type="checkbox" name="key_handed_over" className="form-checkbox" disabled={owing !== null && !paid} />
        <span>Key handed over</span>
      </label>
      {state?.error && <p className="field-error" role="alert">{state.error}</p>}
      <button type="submit" disabled={pending} className="btn-primary btn-lg w-full">
        {pending ? "Saving…" : "Confirm pickup"}
      </button>
    </form>
  );
}
