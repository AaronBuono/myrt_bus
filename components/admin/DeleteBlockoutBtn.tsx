"use client";

import { useActionState } from "react";
import { deleteBlockoutAction } from "@/app/actions/bus";
import type { ActionState } from "@/app/actions/admin";

export default function DeleteBlockoutBtn({ id, label }: { id: string; label: string }) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(deleteBlockoutAction, null);
  return (
    <form
      action={formAction}
      onSubmit={(e) => {
        if (!confirm(`Remove the block-out for ${label}? The bus can be booked on those days again.`)) e.preventDefault();
      }}
      className="inline-flex items-center gap-2"
    >
      <input type="hidden" name="id" value={id} />
      <button type="submit" disabled={pending} className="text-sm font-semibold text-red-600 hover:text-red-800 disabled:opacity-40">
        {pending ? "Removing…" : "Remove"}
      </button>
      {state?.error && <span className="text-sm font-semibold text-red-700">{state.error}</span>}
    </form>
  );
}
