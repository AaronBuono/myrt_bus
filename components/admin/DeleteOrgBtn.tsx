"use client";

import { useActionState } from "react";
import { deleteOrgAction, type ActionState } from "@/app/actions/admin";

export default function DeleteOrgBtn({ orgId, orgName }: { orgId: string; orgName: string }) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(deleteOrgAction, null);
  return (
    <form
      action={formAction}
      onSubmit={(e) => {
        if (!confirm(`Delete "${orgName}"? This cannot be undone.`)) e.preventDefault();
      }}
      className="flex items-center gap-2"
    >
      <input type="hidden" name="id" value={orgId} />
      <button type="submit" disabled={pending} className="text-xs text-red-500 hover:text-red-700 font-semibold disabled:opacity-40">
        {pending ? "Deleting…" : "Delete"}
      </button>
      {state?.error && <span className="text-xs font-semibold text-red-700 max-w-48">{state.error}</span>}
    </form>
  );
}
