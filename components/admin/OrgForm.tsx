"use client";

import { useState, useTransition, type FormEvent } from "react";
import Link from "next/link";
import { upsertOrgAction } from "@/app/actions/admin";

/**
 * Add or edit an organisation. Submitted by hand (not the form `action` prop) so React doesn't
 * reset the fields when the server refuses it, e.g. for a customer code already in use.
 */
export default function OrgForm({ editing }: { editing: Record<string, unknown> | null }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setError(null);
    startTransition(async () => {
      const res = await upsertOrgAction(null, fd);
      if (res?.error) setError(res.error);
    });
  }

  return (
    <form onSubmit={onSubmit} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      {editing && <input type="hidden" name="id" value={editing.id as string} />}

      <div className="sm:col-span-2">
        <label className="form-label">Organisation Name *</label>
        <input name="name" required defaultValue={editing?.name as string} className="form-input" />
      </div>

      <div>
        <label className="form-label" htmlFor="org-category">Category *</label>
        <select id="org-category" name="category" required defaultValue={(editing?.category as string) ?? "a"} className="form-input">
          <option value="a">Cat A: Community rate</option>
          <option value="b">Cat B: Standard rate</option>
          <option value="c">Cat C: No charge</option>
        </select>
      </div>

      <div>
        <label className="form-label" htmlFor="org-code">Customer code</label>
        <input
          id="org-code"
          name="customer_code"
          defaultValue={(editing?.customer_code as string) ?? ""}
          className="form-input font-mono uppercase"
          maxLength={20}
          autoComplete="off"
          placeholder="e.g. AH01"
        />
        <p className="text-xs text-[#5E6470] mt-1">
          The booker types this on the booking form to get this organisation&apos;s rate. Needed for Cat A and Cat C.
          Give it only to the organisation&apos;s contact. Letters, numbers and hyphens.
        </p>
      </div>

      <div>
        <label className="form-label">Invoicing Frequency</label>
        <select name="invoicing_frequency" defaultValue={(editing?.invoicing_frequency as string) ?? ""} className="form-input">
          <option value="">Not invoiced (pays before the key is handed over)</option>
          <option value="monthly">Monthly</option>
          <option value="quarterly">Quarterly</option>
        </select>
      </div>

      <div>
        <label className="form-label">Authorised Contact *</label>
        <input name="authorised_contact" required defaultValue={editing?.authorised_contact as string} className="form-input" />
      </div>

      <div>
        <label className="form-label">Contact Phone *</label>
        <input name="contact_phone" required defaultValue={editing?.contact_phone as string} className="form-input" />
      </div>

      <div className="sm:col-span-2">
        <label className="form-label">Contact Email *</label>
        <input type="email" name="contact_email" required defaultValue={editing?.contact_email as string} className="form-input" />
      </div>

      <div className="sm:col-span-2 border-t border-[#DDE1EA] pt-4">
        <p className="text-xs font-bold text-[#5E6470] uppercase tracking-wide mb-3">Public Liability Insurance</p>
        <div className="flex items-center gap-4 mb-3">
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input
              type="radio"
              name="has_public_liability"
              value="true"
              defaultChecked={(editing?.has_public_liability as boolean) === true || !editing}
              className="form-checkbox"
            />
            Has insurance
          </label>
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input
              type="radio"
              name="has_public_liability"
              value="false"
              defaultChecked={(editing?.has_public_liability as boolean) === false}
              className="form-checkbox"
            />
            No insurance
          </label>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="form-label">Insurer Name</label>
            <input name="insurer_name" defaultValue={editing?.insurer_name as string} className="form-input" />
          </div>
          <div>
            <label className="form-label">Policy Number</label>
            <input name="policy_number" defaultValue={editing?.policy_number as string} className="form-input" />
          </div>
          <div>
            <label className="form-label">Policy Expiry</label>
            <input
              type="date"
              name="policy_expiry_date"
              defaultValue={editing?.policy_expiry_date as string}
              className="form-input"
            />
          </div>
        </div>
      </div>

      <div className="sm:col-span-2">
        <label className="form-label">Notes</label>
        <textarea
          name="notes"
          rows={3}
          defaultValue={editing?.notes as string}
          className="form-input resize-y"
        />
      </div>

      {error && <p className="sm:col-span-2 text-sm font-semibold text-red-700" role="alert">{error}</p>}

      <div className="sm:col-span-2 flex gap-3">
        <button type="submit" disabled={pending} className="btn-primary disabled:opacity-50">
          {pending ? "Saving…" : editing ? "Save Changes" : "Add Organisation"}
        </button>
        <Link href="/admin?section=orgs" className="btn-secondary">Cancel</Link>
      </div>
    </form>
  );
}
