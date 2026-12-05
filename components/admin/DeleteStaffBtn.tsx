"use client";

import { deleteStaffUserAction } from "@/app/actions/admin";
import { useTransition } from "react";

export default function DeleteStaffBtn({ userId, name }: { userId: string; name: string }) {
  const [pending, startTransition] = useTransition();

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!confirm(`Delete ${name}? This removes their staff record and can't be undone.`)) return;
    const form = e.currentTarget;
    startTransition(() => {
      deleteStaffUserAction(new FormData(form));
    });
  }

  return (
    <form onSubmit={handleSubmit}>
      <input type="hidden" name="userId" value={userId} />
      <button type="submit" disabled={pending} className="text-xs font-semibold text-red-700 hover:text-red-900 disabled:opacity-40">
        {pending ? "Deleting…" : "Delete"}
      </button>
    </form>
  );
}
