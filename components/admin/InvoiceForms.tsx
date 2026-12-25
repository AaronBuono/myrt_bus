"use client";

import { useActionState } from "react";
import type { ActionState } from "@/app/actions/admin";
import {
  cancelInvoiceAction, clearInvoicePaidAction, markInvoicePaidAction, resendInvoiceAction, saveInvoiceSettingsAction, sendInvoiceAction,
} from "@/app/actions/invoices";
import { formatAbn, money, type InvoiceSettings } from "@/lib/invoice";
import { PAYMENT_METHODS, PAYMENT_METHOD_LABELS } from "@/lib/payment";

function Result({ state }: { state: ActionState }) {
  if (state?.error) return <p role="alert" className="text-sm font-semibold text-red-700">{state.error}</p>;
  if (state?.message) return <p role="status" className="text-sm font-semibold text-green-800">{state.message}</p>;
  return null;
}

const ask = (q: string) => (e: React.FormEvent) => { if (!window.confirm(q)) e.preventDefault(); };

export function SendInvoiceForm({ id, count, total, email, organisation, blocked }: {
  id: string; count: number; total: number; email: string; organisation: string; blocked: string | null;
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(sendInvoiceAction, null);
  return (
    <form action={action} onSubmit={ask(`Email an invoice for ${money(total)} to ${organisation} at ${email}?`)} className="space-y-3">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="count" value={count} />
      <input type="hidden" name="total" value={total.toFixed(2)} />
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label className="form-label" htmlFor={`po-${id}`}>Their order number (if they gave one)</label>
          <input id={`po-${id}`} name="po_number" maxLength={60} autoComplete="off" className="form-input w-64" />
        </div>
        <a href={`/api/staff/invoice/${id}`} target="_blank" rel="noreferrer" className="btn-secondary text-sm">Preview PDF</a>
        <button type="submit" disabled={pending || !!blocked} className="btn-primary text-sm disabled:opacity-40">
          {pending ? "Sending…" : "Send invoice"}
        </button>
      </div>
      {blocked && <p className="text-sm text-[#5E6470]">{blocked}</p>}
      <Result state={state} />
    </form>
  );
}

export function SentInvoiceForms({ id, number, email }: { id: string; number: string; email: string }) {
  const [paid, payAction, paying] = useActionState<ActionState, FormData>(markInvoicePaidAction, null);
  const [sent, sendAction, sending] = useActionState<ActionState, FormData>(resendInvoiceAction, null);
  const [cancelled, cancelAction, cancelling] = useActionState<ActionState, FormData>(cancelInvoiceAction, null);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <form action={payAction} className="flex flex-wrap items-center gap-3">
          <input type="hidden" name="id" value={id} />
          <label htmlFor={`pay-${id}`} className="text-sm font-semibold">Paid by</label>
          <select id={`pay-${id}`} name="payment_method" defaultValue="eft" className="form-input w-auto">
            {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{PAYMENT_METHOD_LABELS[m]}</option>)}
          </select>
          <button type="submit" disabled={paying} className="btn-primary text-sm disabled:opacity-40">{paying ? "Saving…" : "Mark paid"}</button>
        </form>
        <form action={sendAction} onSubmit={ask(`Email ${number} to ${email} again?`)}>
          <input type="hidden" name="id" value={id} />
          <button type="submit" disabled={sending} className="btn-secondary text-sm disabled:opacity-40">{sending ? "Sending…" : "Email it again"}</button>
        </form>
      </div>
      <details>
        <summary className="cursor-pointer text-sm font-semibold text-red-700">Something wrong? Cancel this invoice</summary>
        <form action={cancelAction} className="mt-3 flex flex-wrap items-end gap-3">
          <input type="hidden" name="id" value={id} />
          <div>
            <label className="form-label" htmlFor={`why-${id}`}>Why</label>
            <input id={`why-${id}`} name="reason" required maxLength={200} className="form-input w-72" />
          </div>
          <button type="submit" disabled={cancelling} className="btn-secondary text-sm disabled:opacity-40">{cancelling ? "Cancelling…" : `Cancel ${number}`}</button>
          <p className="w-full text-sm text-[#5E6470]">Its hires go onto a new draft for you to fix and send. The organisation isn&apos;t told, so let them know to ignore {number}.</p>
        </form>
      </details>
      <Result state={paid} /><Result state={sent} /><Result state={cancelled} />
    </div>
  );
}

export function UndoInvoicePaid({ id }: { id: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(clearInvoicePaidAction, null);
  return (
    <form action={action} onSubmit={ask("Mark this invoice, and every hire on it, as NOT paid?")} className="flex items-center gap-3">
      <input type="hidden" name="id" value={id} />
      <button type="submit" disabled={pending} className="btn-secondary text-sm disabled:opacity-40">{pending ? "Saving…" : "Undo paid"}</button>
      <Result state={state} />
    </form>
  );
}

export function InvoiceSettingsForm({ s }: { s: InvoiceSettings }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(saveInvoiceSettingsAction, null);
  const field = (name: string, label: string, value: string, hint?: string) => (
    <div>
      <label className="form-label" htmlFor={`inv-${name}`}>{label}</label>
      <input id={`inv-${name}`} name={name} defaultValue={value} autoComplete="off" className="form-input" />
      {hint && <p className="mt-1 text-xs text-[#5E6470]">{hint}</p>}
    </div>
  );
  return (
    // Keyed by the saved values so the fields show them after a save (React resets a form action's inputs).
    <form key={JSON.stringify(s)} action={action} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      {field("registered_name", "Club's registered name", s.registeredName)}
      {field("abn", "ABN", formatAbn(s.abn))}
      <div className="sm:col-span-2">
        <label className="form-label" htmlFor="inv-postal">Postal address</label>
        <textarea id="inv-postal" name="postal_address" rows={2} defaultValue={s.postalAddress} className="form-input resize-y" />
      </div>
      {field("account_name", "Pay into: account name", s.accountName)}
      <div className="grid grid-cols-2 gap-3">
        {field("bsb", "BSB", s.bsb)}
        {field("account_number", "Account number", s.accountNumber)}
      </div>
      {field("treasurer_name", "Treasurer (optional)", s.treasurerName)}
      {field("treasurer_mobile", "Treasurer's phone (optional)", s.treasurerMobile, "Printed on the invoice.")}
      <div>
        <label className="form-label" htmlFor="inv-due">Days to pay</label>
        <input id="inv-due" type="number" min={1} max={90} name="due_days" defaultValue={s.dueDays} className="form-input w-28" />
      </div>
      <div>
        <label className="form-label" htmlFor="inv-gst">Is the club registered for GST?</label>
        <select id="inv-gst" name="gst_registered" defaultValue={s.gstRegistered === null ? "" : s.gstRegistered ? "yes" : "no"} className="form-input">
          <option value="">Not answered yet</option>
          <option value="no">No</option>
          <option value="yes">Yes</option>
        </select>
      </div>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <button type="submit" disabled={pending} className="btn-primary disabled:opacity-40">{pending ? "Saving…" : "Save invoice details"}</button>
        <Result state={state} />
      </div>
    </form>
  );
}
