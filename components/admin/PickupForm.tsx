"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { recordPickupAction, type CounterState } from "@/app/actions/counter";
import { PAYMENT_METHODS, PAYMENT_METHOD_LABELS } from "@/lib/payment";

function fmtAUD(n: number) {
  return new Intl.NumberFormat("en-AU", { style: "currency", currency: "AUD" }).format(n);
}

export type PrevKeys = {
  id: string; reference: string; contact: string | null;
  /** Set when that hire is still out (or its key was collected early): the other key is with them, so no tick. */
  stillOutUntil?: string | null;
};

/**
 * `owing` = amount the hirer must pay before getting the key (null when nothing is owed at pickup).
 * `prevKeys` = the hire before this one, when its keys were never ticked back: WAW get a pop-up
 * before handing over, and can mark them back and carry on (it doesn't block).
 */
export type KeyHolder = { reference: string; contact: string | null; until: string };

export default function PickupForm({ bookingId, owing, prevKeys = null, keysOut = [] }: {
  bookingId: string; owing: number | null; prevKeys?: PrevKeys | null;
  /** Other hires holding a key now. Two keys: with both out, WAW get a warning (not a block). */
  keysOut?: KeyHolder[];
}) {
  const [state, formAction, pending] = useActionState<CounterState, FormData>(recordPickupAction, null);
  const [paid, setPaid] = useState(false);
  const [askPrev, setAskPrev] = useState(false);
  const [prevConfirmed, setPrevConfirmed] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const continueRef = useRef<HTMLButtonElement>(null);

  useEffect(() => { if (askPrev) continueRef.current?.focus(); }, [askPrev]);

  if (state?.ok) {
    return <p className="counter-ok">✓ Keys handed over</p>;
  }

  return (
    <form
      ref={formRef}
      action={formAction}
      onSubmit={(e) => { if (prevKeys && !prevConfirmed) { e.preventDefault(); setAskPrev(true); } }}
      className="space-y-4"
    >
      <input type="hidden" name="bookingId" value={bookingId} />
      {prevKeys && prevConfirmed && !prevKeys.stillOutUntil && <input type="hidden" name="prev_keys_back" value={prevKeys.id} />}
      {askPrev && prevKeys && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div role="alertdialog" aria-modal="true" aria-labelledby="prev-keys-title" aria-describedby="prev-keys-body"
               className="w-full max-w-md space-y-4 rounded-xl bg-white p-5 shadow-xl">
            {prevKeys.stillOutUntil ? (
              <>
                <h3 id="prev-keys-title" className="text-xl font-bold text-brand-blue">The other key is out</h3>
                <p id="prev-keys-body" className="text-base">
                  The hire before this one, <span className="font-mono font-bold">{prevKeys.reference}</span>
                  {prevKeys.contact ? ` (${prevKeys.contact})` : ""}, has a key until {prevKeys.stillOutUntil}.
                  Hand over the spare key. Don&apos;t tick their key back.
                </p>
              </>
            ) : (
              <>
                <h3 id="prev-keys-title" className="text-xl font-bold text-brand-blue">Keys not ticked back last time</h3>
                <p id="prev-keys-body" className="text-base">
                  The last hire, <span className="font-mono font-bold">{prevKeys.reference}</span>
                  {prevKeys.contact ? ` (${prevKeys.contact})` : ""}, wasn&apos;t ticked as keys back. If you have the keys,
                  mark them back and carry on with this handover.
                </p>
              </>
            )}
            <div className="flex flex-col gap-2">
              <button
                ref={continueRef}
                type="button"
                className="btn-primary btn-lg w-full"
                onClick={() => {
                  flushSync(() => { setPrevConfirmed(true); setAskPrev(false); });
                  formRef.current?.requestSubmit();
                }}
              >
                {prevKeys.stillOutUntil ? "Continue handover" : "Mark keys back and continue"}
              </button>
              <button type="button" className="btn-secondary w-full" onClick={() => setAskPrev(false)}>Go back</button>
            </div>
          </div>
        </div>
      )}
      {keysOut.length >= 2 && (
        <div role="alert" className="rounded-lg border-2 border-amber-400 bg-amber-50 p-3 text-[15px]">
          <p className="font-bold">Both keys should be out already</p>
          <ul className="mt-1 list-disc pl-5">
            {keysOut.map((k) => (
              <li key={k.reference}><span className="font-mono">{k.reference}</span>{k.contact ? ` (${k.contact})` : ""}, back by {k.until}</li>
            ))}
          </ul>
          <p className="mt-1">If you have a key in hand, one of these was dropped off without being ticked. Tick it back on its day, then carry on.</p>
        </div>
      )}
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
      <label className="counter-check">
        <input type="checkbox" name="key_handed_over" className="form-checkbox" disabled={owing !== null && !paid} />
        <span>Key handed over</span>
      </label>
      {state?.error && <p className="field-error" role="alert">{state.error}</p>}
      <button type="submit" disabled={pending} className="btn-primary btn-lg w-full">
        {pending ? "Saving…" : "Confirm keys handed over"}
      </button>
    </form>
  );
}
