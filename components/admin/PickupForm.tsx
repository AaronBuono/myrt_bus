"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { recordPickupAction, type CounterState } from "@/app/actions/counter";
import { KEY_UNKNOWN, type KeyChoice } from "@/lib/keys";
import { PAYMENT_METHODS, PAYMENT_METHOD_LABELS } from "@/lib/payment";

function fmtAUD(n: number) {
  return new Intl.NumberFormat("en-AU", { style: "currency", currency: "AUD" }).format(n);
}

export type PrevKeys = {
  id: string; reference: string; contact: string | null;
  /** Set when that hire is still out (or its key was collected early): the other key is with them, so no tick. */
  stillOutUntil?: string | null;
  /** Which key they had, when it was named at the handover. */
  keyId?: string | null; keyName?: string | null;
};

/**
 * `owing` = amount the hirer must pay before getting the key (null when nothing is owed at pickup).
 * `prevKeys` = the hire before this one, when its keys were never ticked back: WAW get a pop-up
 * before handing over, and can mark them back and carry on (it doesn't block).
 */
export type KeyHolder = { reference: string; contact: string | null; until: string };

export default function PickupForm({ bookingId, owing, prevKeys = null, keysOut = [], keys = [] }: {
  bookingId: string; owing: number | null; prevKeys?: PrevKeys | null;
  /** Other hires holding a key now. With as many out as there are keys, WAW get a warning (not a block). */
  keysOut?: KeyHolder[];
  /** The keys in use, to choose from. */
  keys?: KeyChoice[];
}) {
  const [state, formAction, pending] = useActionState<CounterState, FormData>(recordPickupAction, null);
  const [paid, setPaid] = useState(false);
  const [askPrev, setAskPrev] = useState(false);
  const [keyId, setKeyId] = useState("");
  /** The pop-up's answer: null = not asked yet, true = tick the last hire's key back, false = leave it. */
  const [prevBack, setPrevBack] = useState<boolean | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const continueRef = useRef<HTMLButtonElement>(null);

  useEffect(() => { if (askPrev) continueRef.current?.focus(); }, [askPrev]);

  // No pop-up when the key list already covers it: that hire's key is the one being handed over
  // (choosing it ticks it back), or it's shown there as still out.
  const askAboutPrev = !!prevKeys && !(prevKeys.keyId && (prevKeys.keyId === keyId || prevKeys.stillOutUntil));
  const chosen = keys.find((k) => k.id === keyId);
  const answer = (back: boolean) => {
    flushSync(() => { setPrevBack(back); setAskPrev(false); });
    formRef.current?.requestSubmit();
  };

  if (state?.ok) {
    return <p className="counter-ok">✓ Keys handed over</p>;
  }

  return (
    <form
      ref={formRef}
      action={formAction}
      onSubmit={(e) => { if (askAboutPrev && prevBack === null) { e.preventDefault(); setAskPrev(true); } }}
      className="space-y-4"
    >
      <input type="hidden" name="bookingId" value={bookingId} />
      {prevKeys && prevBack && !prevKeys.stillOutUntil && <input type="hidden" name="prev_keys_back" value={prevKeys.id} />}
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
                  {prevKeys.contact ? ` (${prevKeys.contact})` : ""}, wasn&apos;t ticked as keys back.
                  Is {prevKeys.keyName ?? "their key"} back at WAW?
                </p>
              </>
            )}
            <div className="flex flex-col gap-2">
              <button
                ref={continueRef}
                type="button"
                className="btn-primary btn-lg w-full"
                onClick={() => answer(!prevKeys.stillOutUntil)}
              >
                {prevKeys.stillOutUntil ? "Continue handover" : "Mark keys back and continue"}
              </button>
              {!prevKeys.stillOutUntil && (
                <button type="button" className="btn-secondary btn-lg w-full" onClick={() => answer(false)}>Not back yet, continue</button>
              )}
              <button type="button" className="btn-secondary w-full" onClick={() => setAskPrev(false)}>Go back</button>
            </div>
          </div>
        </div>
      )}
      {keys.length > 0 && keysOut.length >= keys.length && (
        <div role="alert" className="rounded-lg border-2 border-amber-400 bg-amber-50 p-3 text-[15px]">
          <p className="font-bold">{keys.length === 2 ? "Both keys" : `All ${keys.length} keys`} should be out already</p>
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
      <fieldset className="space-y-2">
        <legend className="field-label">Which key are you handing over?</legend>
        {keys.map((k) => {
          const live = !!k.heldBy?.live;
          return (
            <label key={k.id} className={`counter-check has-[:checked]:border-brand-blue has-[:checked]:bg-[#EEF2FF] ${live ? "cursor-not-allowed opacity-60" : ""}`}>
              <input type="radio" name="key_id" required value={k.id} checked={keyId === k.id} disabled={live}
                onChange={() => { setKeyId(k.id); setPrevBack(null); }} className="mt-0.5 h-5 w-5 flex-shrink-0" />
              <span>
                <span className="font-bold">{k.name}</span>
                {k.heldBy && (
                  <span className="block text-[15px] text-[#5E6470]">
                    {live ? "Out" : "Not ticked back"}: {k.heldBy.reference}{k.heldBy.contact ? ` (${k.heldBy.contact})` : ""}{live ? ` until ${k.heldBy.until}` : ""}
                  </span>
                )}
              </span>
            </label>
          );
        })}
        <label className="counter-check has-[:checked]:border-brand-blue has-[:checked]:bg-[#EEF2FF]">
          <input type="radio" name="key_id" required value={KEY_UNKNOWN} checked={keyId === KEY_UNKNOWN}
            onChange={() => { setKeyId(KEY_UNKNOWN); setPrevBack(null); }} className="mt-0.5 h-5 w-5 flex-shrink-0" />
          <span>Not sure, or no tag on the key</span>
        </label>
        {chosen?.heldBy && !chosen.heldBy.live && (
          <p className="text-[15px] text-[#5E6470]">This also ticks {chosen.name} back from {chosen.heldBy.reference}.</p>
        )}
      </fieldset>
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
