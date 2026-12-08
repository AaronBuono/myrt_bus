"use client";

import { useActionState } from "react";
import { saveBlockoutAction } from "@/app/actions/bus";
import type { ActionState } from "@/app/actions/admin";
import { BLOCKOUT_REASONS, type Blockout } from "@/lib/bus";

export default function BlockoutForm({ blockout, today, cancelHref }: { blockout?: Blockout; today: string; cancelHref?: string }) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(saveBlockoutAction, null);
  const editing = !!blockout;

  return (
    <form action={formAction} className="space-y-4">
      {editing && <input type="hidden" name="id" value={blockout.id} />}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="bo-start" className="form-label">First day off the road</label>
          <input id="bo-start" type="date" name="startDate" required defaultValue={blockout?.startDate ?? today} className="form-input" />
        </div>
        <div>
          <label htmlFor="bo-end" className="form-label">Last day off the road</label>
          <input id="bo-end" type="date" name="endDate" required defaultValue={blockout?.endDate ?? today} className="form-input" />
        </div>
        <div>
          <label htmlFor="bo-reason" className="form-label">Reason</label>
          <select id="bo-reason" name="reason" required defaultValue={blockout?.reason ?? "maintenance"} className="form-input">
            {Object.entries(BLOCKOUT_REASONS).map(([k, label]) => (
              <option key={k} value={k}>{label}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="bo-notes" className="form-label">Notes (staff only)</label>
          <input id="bo-notes" name="notes" defaultValue={blockout?.notes ?? ""} placeholder="e.g. 60,000 km service at Myrtleford Toyota" className="form-input" />
        </div>
      </div>
      <p className="text-sm text-[#5E6470]">
        Whole days. Nobody can book the bus on these days, online or at WAW. Hirers just see the dates as unavailable.
      </p>
      {state?.error && <p className="field-error">{state.error}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={pending} className="btn-primary">
          {pending ? "Saving…" : editing ? "Save changes" : "Block out the bus"}
        </button>
        {cancelHref && <a href={cancelHref} className="btn-secondary">Cancel</a>}
      </div>
    </form>
  );
}
