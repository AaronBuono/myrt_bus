"use client";

import { useActionState } from "react";
import { keysBackAction, type CounterState } from "@/app/actions/counter";

/** WAW or admin: tick that the keys are back through the key slot. Optional, but the next handover asks about it. */
export default function KeysBackBtn({ bookingId, stillOut = false }: { bookingId: string; stillOut?: boolean }) {
  const [state, formAction, pending] = useActionState<CounterState, FormData>(keysBackAction, null);
  if (state?.ok) return <p className="counter-ok">✓ Keys back</p>;
  return (
    <form action={formAction} className="space-y-2">
      <input type="hidden" name="bookingId" value={bookingId} />
      <button type="submit" disabled={pending} className="btn-primary btn-lg w-full">
        {pending ? "Saving…" : "Keys are back from the key slot"}
      </button>
      {stillOut && (
        <p className="text-[15px] text-[#5E6470]">
          The hirer hasn&apos;t recorded the drop-off. Ticking this marks the bus as dropped off.
        </p>
      )}
      {state?.error && <p className="field-error" role="alert">{state.error}</p>}
    </form>
  );
}
