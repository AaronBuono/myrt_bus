import Link from "next/link";
import { InvoiceSettingsForm, SendInvoiceForm, SentInvoiceForms, UndoInvoicePaid } from "@/components/admin/InvoiceForms";
import { invoiceState, missingInvoiceSettings, money, type InvoiceState } from "@/lib/invoice";
import { refreshInvoiceDrafts } from "@/lib/notifications";
import { getInvoices, getInvoiceSettings, type InvoiceDetail } from "@/lib/queries/invoices";
import { fmtInstantDate, fmtIsoDateLong, todayInMelbourne } from "@/lib/time";

const BADGE: Record<InvoiceState, [string, string]> = {
  draft: ["Draft", "bg-[#EEF2FF] text-brand-blue"],
  sent: ["Waiting for payment", "bg-amber-100 text-amber-900"],
  overdue: ["Overdue", "bg-red-100 text-red-800"],
  paid: ["Paid", "bg-green-100 text-green-900"],
  cancelled: ["Cancelled", "bg-gray-200 text-gray-700"],
};

function Lines({ invoice }: { invoice: InvoiceDetail }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[44rem] text-sm">
        <thead>
          <tr className="border-b border-[#DDE1EA] text-left text-[#5E6470]">
            <th className="py-2 pr-4 font-semibold">Booking</th><th className="py-2 pr-4 font-semibold">Dates</th>
            <th className="py-2 pr-4 font-semibold">Booked by</th><th className="py-2 pr-4 font-semibold">Destination</th>
            <th className="py-2 pr-4 text-right font-semibold">Rate</th><th className="py-2 text-right font-semibold">Total</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[#F0F1F4]">
          {invoice.lines.map((l) => (
            <tr key={l.bookingId} className="align-top">
              <td className="py-2 pr-4"><Link className="whitespace-nowrap font-mono font-semibold text-brand-blue underline" href={`/admin?section=bookings&bookingId=${l.bookingId}`}>{l.reference}</Link></td>
              <td className="py-2 pr-4">{fmtIsoDateLong(l.startDate)}{l.endDate !== l.startDate && ` to ${fmtIsoDateLong(l.endDate)}`}
                {invoice.status === "draft" && l.status === "confirmed" && (
                  <p className="font-semibold text-red-700">Never picked up on the portal. Check the hire went ahead; if not, cancel the booking.</p>
                )}
              </td>
              <td className="py-2 pr-4">{l.bookedBy}</td>
              <td className="py-2 pr-4">{l.destination}</td>
              <td className="whitespace-nowrap py-2 pr-4 text-right">{l.days} × {money(l.ratePerDay)}</td>
              <td className="py-2 text-right font-semibold">{money(l.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default async function InvoicesSection() {
  await refreshInvoiceDrafts();
  const [invoices, settings] = await Promise.all([getInvoices(), getInvoiceSettings()]);
  const today = todayInMelbourne();
  const missing = missingInvoiceSettings(settings);
  const drafts = invoices.filter((i) => i.status === "draft");
  const issued = invoices.filter((i) => i.status !== "draft");

  return (
    <div className="max-w-5xl space-y-6">
      <section className="space-y-4">
        <div>
          <h2 className="text-lg font-bold text-brand-blue">Ready to check</h2>
          <p className="text-sm text-[#5E6470]">One draft per invoiced organisation, made on the 1st from last month&apos;s hires. Nothing goes out until you press Send.</p>
        </div>
        {drafts.length === 0 && <div className="card text-[#5E6470]">No drafts. Hires by invoiced organisations show here once their month is over.</div>}
        {drafts.map((i) => (
          <div key={i.id} className="card space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-base font-bold">{i.organisation}</h3>
              <p className="text-lg font-bold">{money(i.total)}</p>
            </div>
            <p className="text-sm text-[#5E6470]">{i.email ? `Goes to ${[i.contact, i.email].filter(Boolean).join(", ")}` : "No email saved"}</p>
            <Lines invoice={i} />
            <SendInvoiceForm
              id={i.id} count={i.lines.length} total={i.total} email={i.email} organisation={i.organisation}
              blocked={missing.length ? "Fill in the invoice details below before sending." : !i.email ? "Add this organisation's email in Settings, Organisations before sending." : null}
            />
          </div>
        ))}
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-bold text-brand-blue">Sent</h2>
        {issued.length === 0 && <div className="card text-[#5E6470]">No invoices sent yet.</div>}
        {issued.map((i) => {
          const state = invoiceState(i, today);
          const undelivered = i.emailStatus === "bounced" || i.emailStatus === "failed" || !i.sentAt;
          return (
            <details key={i.id} className="card" open={state === "overdue" || (state === "sent" && undelivered)}>
              <summary className="flex cursor-pointer flex-wrap items-center gap-x-4 gap-y-1">
                <span className="font-mono font-bold text-brand-blue">{i.number}</span>
                <span className="font-semibold">{i.organisation}</span>
                <span className={`rounded-full px-3 py-1 text-sm font-semibold ${BADGE[state][1]}`}>{BADGE[state][0]}</span>
                <span className="ml-auto font-bold">{money(i.total)}</span>
              </summary>
              <div className="mt-4 space-y-4">
                <p className="text-sm text-[#5E6470]">
                  Dated {fmtIsoDateLong(i.invoiceDate!)}, due {fmtIsoDateLong(i.dueDate!)}, to {i.email}{i.poNumber && `, their order number ${i.poNumber}`}.
                  {i.paidAt && ` Paid ${fmtInstantDate(i.paidAt)}.`}
                  {i.cancelledAt && ` Cancelled ${fmtInstantDate(i.cancelledAt)}: ${i.cancelledReason}`}
                </p>
                {state !== "cancelled" && state !== "paid" && undelivered && (
                  <p className="font-semibold text-red-700">The email didn&apos;t arrive. If the address is wrong, fix it in Settings, Organisations, then cancel this invoice and send the new draft.</p>
                )}
                <Lines invoice={i} />
                <a href={`/api/staff/invoice/${i.id}`} target="_blank" rel="noreferrer" className="btn-secondary inline-block text-sm">Open PDF</a>
                {(state === "sent" || state === "overdue") && <SentInvoiceForms id={i.id} number={i.number!} email={i.email} />}
                {state === "paid" && <UndoInvoicePaid id={i.id} />}
              </div>
            </details>
          );
        })}
      </section>

      <details className="card" open={missing.length > 0}>
        <summary className="cursor-pointer text-base font-bold text-brand-blue">Invoice details</summary>
        {missing.length > 0 && <p className="mt-3 text-sm font-semibold text-red-700">Still needed before you can send: {missing.join(", ")}.</p>}
        <div className="mt-4"><InvoiceSettingsForm s={settings} /></div>
      </details>
    </div>
  );
}
