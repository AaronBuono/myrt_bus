"use client";

import { useActionState } from "react";
import { updateBusDetailsAction } from "@/app/actions/bus";
import type { ActionState } from "@/app/actions/admin";
import type { BusDetails } from "@/lib/queries/bus";

function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="form-label">{label}</label>
      {children}
    </div>
  );
}

export default function BusDetailsForm({ bus }: { bus: BusDetails }) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(updateBusDetailsAction, null);

  return (
    <form action={formAction} className="space-y-5">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field id="bus-make" label="Make"><input id="bus-make" name="make" defaultValue={bus.make ?? ""} placeholder="Toyota" className="form-input" /></Field>
        <Field id="bus-model" label="Model"><input id="bus-model" name="model" defaultValue={bus.model ?? ""} placeholder="HiAce Commuter" className="form-input" /></Field>
        <Field id="bus-year" label="Year"><input id="bus-year" name="year" inputMode="numeric" maxLength={4} defaultValue={bus.year ?? ""} className="form-input" /></Field>
        <Field id="bus-rego" label="Rego"><input id="bus-rego" name="rego" defaultValue={bus.rego ?? ""} className="form-input uppercase" /></Field>
        <Field id="bus-fleet" label="Fleet / asset number"><input id="bus-fleet" name="fleetNumber" defaultValue={bus.fleetNumber ?? ""} className="form-input" /></Field>
        <div className="sm:col-span-2">
          <Field id="bus-notes" label="Notes"><textarea id="bus-notes" name="notes" rows={2} defaultValue={bus.notes ?? ""} className="form-input resize-y" /></Field>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 border-t border-[#F0F1F4] pt-4 sm:grid-cols-2">
        <div className="space-y-3">
          <h3 className="text-base font-bold">Last service</h3>
          <Field id="bus-svc-date" label="Date"><input id="bus-svc-date" type="date" name="lastServiceDate" defaultValue={bus.lastServiceDate ?? ""} className="form-input" /></Field>
          <Field id="bus-svc-notes" label="Notes"><textarea id="bus-svc-notes" name="lastServiceNotes" rows={3} defaultValue={bus.lastServiceNotes ?? ""} placeholder="Who did it, km, what was done, next due" className="form-input resize-y" /></Field>
        </div>
        <div className="space-y-3">
          <h3 className="text-base font-bold">Last tyre change</h3>
          <Field id="bus-tyre-date" label="Date"><input id="bus-tyre-date" type="date" name="lastTyreDate" defaultValue={bus.lastTyreDate ?? ""} className="form-input" /></Field>
          <Field id="bus-tyre-notes" label="Notes"><textarea id="bus-tyre-notes" name="lastTyreNotes" rows={3} defaultValue={bus.lastTyreNotes ?? ""} placeholder="Which tyres, km, who did it" className="form-input resize-y" /></Field>
        </div>
      </div>

      {state?.error && <p className="field-error">{state.error}</p>}
      {state?.ok && <p className="text-[15px] font-semibold text-green-700">{state.message}</p>}
      <button type="submit" disabled={pending} className="btn-primary">{pending ? "Saving…" : "Save bus details"}</button>
    </form>
  );
}
