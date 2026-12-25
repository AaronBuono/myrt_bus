import React from "react";
import { CATEGORY_LABELS, isCategory } from "@/lib/category";
import { getBookingDetail, getBookingAudit, getBookingEmails } from "@/lib/queries/admin";
import { getTripForStaff, PHOTO_RETENTION_DAYS, type StaffTripView, type TripCheck } from "@/lib/queries/trip";
import { PHOTO_LABELS } from "@/lib/trip-messages";
import { getBookingInvoiceNumber } from "@/lib/queries/invoices";
import { getKeys } from "@/lib/queries/keys";
import ChangeKeyForm from "@/components/admin/ChangeKeyForm";
import KeysBackBtn from "@/components/admin/KeysBackBtn";
import StatusBadge from "@/components/admin/StatusBadge";
import CancelBookingBtn from "@/components/admin/CancelBookingBtn";
import ResendConfirmationBtn from "@/components/admin/ResendConfirmationBtn";
import ModifyDatesForm from "@/components/admin/ModifyDatesForm";
import PaymentForm from "@/components/admin/PaymentForm";
import UndoHandoverBtn from "@/components/admin/UndoHandoverBtn";
import { isAmountUnknown, isPaymentMethod, PAYMENT_METHOD_LABELS } from "@/lib/payment";
import { fmtDateTime, fmtIsoDateLong, daysInclusive, isoDate } from "@/lib/time";
import { formatAuMobile } from "@/lib/validation/booking";
import type { BookingViewer } from "./BookingsSection";
import { setNoSmartphoneAction } from "@/app/actions/counter";

type AdditionalDriverRow = {
  name: string; mobile: string; licence_number: string; licence_state: string | null;
  licence_expiry: string; home_address: string; age_confirmed: boolean;
};

function fmtAUD(n: number) {
  return new Intl.NumberFormat("en-AU", { style: "currency", currency: "AUD" }).format(n);
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 py-2.5 border-b border-[#F0F1F4] last:border-0 sm:flex-row sm:gap-4">
      <span className="text-xs font-semibold text-[#5E6470] uppercase tracking-wide sm:w-40 flex-shrink-0 pt-0.5">{label}</span>
      <span className="text-sm text-[#1A1D23] flex-1 break-words">{value || "—"}</span>
    </div>
  );
}

function SectionCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="card p-0 overflow-hidden">
      <div className="px-5 py-3 bg-[#F8F9FC] border-b border-[#DDE1EA]">
        <h3 className="text-sm font-bold text-brand-blue">{title}</h3>
      </div>
      <div className="px-5 py-1">{children}</div>
    </div>
  );
}

const AUDIT_LABELS: Record<string, string> = {
  created: "Booking created",
  cancelled: "Cancelled",
  dates_changed: "Dates changed",
  picked_up: "Picked up",
  returned: "Dropped off",
  updated: "Updated",
  details_completed: "Details filled in",
  paid: "Marked paid",
  payment_cleared: "Paid tick undone",
  pickup_undone: "Pick-up undone",
  keys_back: "Keys back (ticked)",
  key_changed: "Key changed",
  return_undone: "Drop-off undone",
  confirmation_resent: "Confirmation resent",
  hirer_check_in: "Hirer pick-up (photos)",
  hirer_check_out: "Hirer drop-off (photos)",
};

const EMAIL_STATUS_CLS: Record<string, string> = {
  sent: "badge-blue",
  delivered: "badge-green",
  delivery_delayed: "badge-amber",
  bounced: "badge-red",
  complained: "badge-red",
  failed: "badge-red",
};

/** "Key 1 to Key 2" for a key_changed history entry. */
function keyChange(details: unknown): string {
  const d = (details ?? {}) as { from?: string | null; to?: string | null };
  return `${d.from ?? "not recorded"} to ${d.to ?? "not recorded"}`;
}

function yesNo(v: unknown) {
  return v === null || v === undefined ? "—" : v ? "Yes" : "No";
}

type Props = {
  bookingId: string;
  viewer: BookingViewer;
  modify?: boolean;
};

export default async function BookingDetailSection({ bookingId, viewer, modify = false }: Props) {
  const back = `${viewer.basePath}?section=bookings`;
  const isUuid = /^[0-9a-f-]{36}$/i.test(bookingId);
  const [b, audit, emails, trip] = isUuid
    ? await Promise.all([getBookingDetail(bookingId), getBookingAudit(bookingId), getBookingEmails(bookingId), getTripForStaff(bookingId)])
    : [null, [], [], null];

  if (!b) {
    return (
      <div className="card text-center py-12 text-[#5E6470]">
        <p className="font-semibold">Booking not found.</p>
        <a href={back} className="text-brand-blue hover:underline text-sm mt-2 inline-block">← Back to Bookings</a>
      </div>
    );
  }

  const status = b.status as string;
  const keys = viewer.canManage && b.keys_collected_at ? await getKeys() : [];
  // On a sent invoice: payment, dates and cancelling go through the invoice.
  const invoiceNumber = b.is_invoiced_org ? await getBookingInvoiceNumber(b.id as string) : null;
  const startDate = b.start_date as string;
  const endDate = b.end_date as string;
  const days = daysInclusive(startDate, endDate);
  const self = `${viewer.basePath}?section=bookings&bookingId=${b.id as string}`;
  const detailsPending = b.details_pending === true && status === "confirmed";
  const amountUnknown = isAmountUnknown(b);
  const canCancelThis = viewer.canManage && !invoiceNumber && (status === "confirmed" || status === "picked_up");
  const canChangeThis = viewer.canManage && !invoiceNumber && status === "confirmed";

  return (
    <div className="space-y-4 max-w-3xl">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3 flex-wrap">
          <a href={back} className="btn-secondary text-sm">← Back</a>
          <h2 className="font-mono text-lg font-bold text-brand-blue">{b.reference as string}</h2>
          <StatusBadge status={status} />
        </div>
        {canCancelThis && <CancelBookingBtn bookingId={b.id as string} />}
      </div>

      {(!!b.replaced_by_id || !!b.replaces_booking_id) && (
        <div className="rounded-xl border border-[#C0CFE8] bg-[#EEF2FF] px-4 py-3 text-sm text-brand-blue">
          {!!b.replaced_by_id && (
            <p>Dates were changed. Replaced by <a className="font-mono font-bold underline" href={`${viewer.basePath}?section=bookings&bookingId=${b.replaced_by_id as string}`}>{b.replaced_by_reference as string}</a>.</p>
          )}
          {!!b.replaces_booking_id && (
            <p>Replaces <a className="font-mono font-bold underline" href={`${viewer.basePath}?section=bookings&bookingId=${b.replaces_booking_id as string}`}>{b.replaces_reference as string}</a> (dates changed).</p>
          )}
        </div>
      )}

      {detailsPending && (
        <div className="card flex flex-wrap items-center gap-3 border-amber-400 bg-amber-50 py-3">
          <p className="basis-full text-base">
            <strong>Some details are missing.</strong>{" "}
            WAW took this booking with only the basics. The key can&apos;t be handed over until the rest is filled in.
          </p>
          {viewer.canFlag && <a href={`${viewer.basePath}?section=details&bookingId=${b.id as string}`} className="btn-primary">Fill in the rest</a>}
        </div>
      )}

      {viewer.canManage && status === "confirmed" && (
        <div className="card flex flex-wrap items-center gap-3 py-3">
          {!modify && canChangeThis && <a href={`${self}&modify=1`} className="btn-secondary text-sm">Change dates</a>}
          <ResendConfirmationBtn bookingId={b.id as string} />
        </div>
      )}

      {viewer.canManage && (status === "picked_up" || status === "returned") && (
        <div className="card flex flex-wrap items-center gap-3 py-3">
          <UndoHandoverBtn bookingId={b.id as string} which={status === "picked_up" ? "pickup" : "return"} />
          <span className="text-sm text-[#5E6470]">If it was recorded by mistake.</span>
        </div>
      )}

      {canChangeThis && modify && (
        <ModifyDatesForm
          bookingId={b.id as string}
          startDate={startDate}
          endDate={endDate}
          pickupTime={b.pickup_time as string}
          returnTime={b.dropoff_time as string}
          cancelHref={self}
        />
      )}

      {/* Booking */}
      <SectionCard title="Booking">
        {!!b.key_pickup_at && <Row label="Key from WAW" value={fmtDateTime(b.key_pickup_at)} />}
        <Row label="Pick up" value={fmtDateTime(b.pickup_at)} />
        <Row label="Drop-off" value={<>{fmtDateTime(b.return_at)} <span className="text-[#5E6470]">({days} day{days !== 1 ? "s" : ""})</span></>} />
        <Row label="Zone" value={b.zone_name as string} />
        <Row label="Destination" value={b.destination as string} />
        <Row label="Booked" value={
          b.source === "waw"
            ? `By ${(b.created_by as string | null) ?? "WAW staff"} (WAW) on the hirer's behalf`
            : b.source === "paper"
              ? `Paper booking, copied in by ${(b.created_by as string | null) ?? "an admin"}`
              : b.source === "admin"
                ? `Taken by ${(b.created_by as string | null) ?? "an admin"} (admin) on the hirer's behalf`
                : "Online by the hirer"
        } />
        <Row label="No smartphone" value={
          <span className="flex flex-wrap items-center gap-3">
            <span>
              {b.no_smartphone
                ? "Yes: the portal marks the bus out at the pick-up time and back at the drop-off time"
                : "No: the hirer checks in and out with their phone"}
            </span>
            {viewer.canFlag && status === "confirmed" && (
              <form action={setNoSmartphoneAction}>
                <input type="hidden" name="bookingId" value={b.id as string} />
                {!b.no_smartphone && <input type="hidden" name="value" value="on" />}
                <button type="submit" className="btn-secondary text-sm">
                  {b.no_smartphone ? "Turn off" : "Mark as no smartphone"}
                </button>
              </form>
            )}
          </span>
        } />
        {!!b.purpose && <Row label="Purpose (legacy)" value={b.purpose as string} />}
        {!!b.passenger_count && <Row label="Passengers (legacy)" value={String(b.passenger_count)} />}
      </SectionCard>

      {/* Financials */}
      <SectionCard title="Financials">
        <Row label="Category" value={
          `${isCategory(b.category) ? CATEGORY_LABELS[b.category] : String(b.category)}${b.is_invoiced_org ? ", invoiced" : ""}`
        } />
        <Row label="Customer code" value={(b.customer_code as string | null) ?? "None"} />
        <Row label="Rate (snapshotted)" value={amountUnknown ? "To be confirmed" : `${fmtAUD(Number(b.rate_per_day))}/day`} />
        <Row label="Amount due" value={<span className="font-semibold">{amountUnknown ? "To be confirmed" : fmtAUD(Number(b.amount_due))}</span>} />
        <Row label="Paid" value={
          b.paid_at
            ? <span className="font-semibold text-green-800">
                ✓ {fmtDateTime(b.paid_at)}
                {isPaymentMethod(b.payment_method) ? ` by ${PAYMENT_METHOD_LABELS[b.payment_method].toLowerCase()}` : ""}
                {b.paid_recorded_by ? `, ticked by ${b.paid_recorded_by as string}` : ""}
              </span>
            : Number(b.amount_due) > 0
              ? <span className="font-semibold text-red-700">Not paid: {fmtAUD(Number(b.amount_due))} outstanding</span>
              : amountUnknown ? "Not yet: no price until the details are filled in" : "Nothing to pay"
        } />
        {invoiceNumber && <Row label="Invoice" value={viewer.canManage ? <a className="font-semibold underline" href="/admin?section=invoices">{invoiceNumber}</a> : invoiceNumber} />}
        {viewer.canManage && !invoiceNumber && status !== "cancelled" && !b.details_pending && (!!b.paid_at || Number(b.amount_due) > 0) && (
          <PaymentForm bookingId={b.id as string} paid={!!b.paid_at} />
        )}
      </SectionCard>

      {/* Booker */}
      <SectionCard title="Booker">
        <Row label="Organisation" value={
          (b.organisation_name as string | null) ??
          (b.booker_name !== b.contact_person ? (b.booker_name as string) : "Individual")
        } />
        <Row label="Contact name" value={b.contact_person as string} />
        <Row label="Mobile" value={formatAuMobile(b.contact_phone as string)} />
        <Row label="Email" value={b.booker_email as string} />
        {viewer.showPii && <Row label="Address" value={b.contact_address as string} />}
      </SectionCard>

      {/* Driver */}
      <SectionCard title="Driver">
        <Row label="Full name" value={b.driver_name as string} />
        <Row label="Mobile" value={formatAuMobile(b.driver_mobile as string)} />
        {viewer.showPii && (
          <>
            <Row label="Licence" value={`${(b.licence_state as string) ?? ""} ${(b.licence_number as string) ?? ""}`.trim()} />
            <Row label="Licence expiry" value={b.licence_expiry ? fmtIsoDateLong(isoDate(b.licence_expiry)) : "—"} />
            <Row label="Home address" value={b.home_address as string} />
          </>
        )}
        <Row label="Age confirmed" value={(b.age_confirmed as boolean) ? "Yes — 21 or older" : "Not confirmed"} />
      </SectionCard>

      {/* Additional drivers */}
      {((b.additional_drivers as AdditionalDriverRow[] | null) ?? []).map((a, i) => (
        <SectionCard key={i} title={`Additional driver ${i + 1}`}>
          <Row label="Full name" value={a.name} />
          <Row label="Mobile" value={formatAuMobile(a.mobile)} />
          {viewer.showPii && (
            <>
              <Row label="Licence" value={`${a.licence_state ?? ""} ${a.licence_number}`.trim()} />
              <Row label="Licence expiry" value={fmtIsoDateLong(a.licence_expiry)} />
              <Row label="Home address" value={a.home_address} />
            </>
          )}
          <Row label="Age confirmed" value={a.age_confirmed ? "Yes — 21 or older" : "Not confirmed"} />
        </SectionCard>
      ))}

      {/* Handover */}
      {(status === "picked_up" || status === "returned" || !!b.keys_collected_at) && (
        <SectionCard title="Handover (WAW)">
          {!!b.auto_picked_up_at && (
            <Row label="Out (automatic)" value={`${fmtDateTime(b.auto_picked_up_at)}, marked by the portal (no smartphone)`} />
          )}
          <Row label="Keys handed over" value={b.keys_collected_at ? `${fmtDateTime(b.keys_collected_at)} by ${(b.picked_up_by as string) ?? "—"}` : "—"} />
          {!!b.keys_collected_at && <Row label="Which key" value={(b.key_name as string | null) ?? "Not recorded"} />}
          {viewer.canManage && !!b.keys_collected_at && (
            <div className="border-b border-[#F0F1F4] py-3">
              <ChangeKeyForm bookingId={b.id as string} currentKeyId={(b.key_id as string | null) ?? null} keys={keys} keyIsOut={!b.keys_returned_at} />
            </div>
          )}
          <Row label="Licence sighted" value={yesNo(b.licence_sighted)} />
          <Row label="Key handed over" value={yesNo(b.key_handed_over)} />
          <Row label="Odometer out" value={b.odometer_out !== null ? `${b.odometer_out} km` : "—"} />
          {!!b.auto_returned_at && (
            <Row label="Back (automatic)" value={`${fmtDateTime(b.auto_returned_at)}, marked by the portal (no smartphone)`} />
          )}
          <Row label="Keys back" value={b.keys_returned_at ? `${fmtDateTime(b.keys_returned_at)} by ${(b.returned_by as string) ?? "—"}` : "Not ticked yet"} />
          {(viewer.canManage || viewer.canFlag) && !b.keys_returned_at && (status === "picked_up" || status === "returned" || !!b.keys_collected_at) && (
            <div className="py-3"><KeysBackBtn bookingId={b.id as string} stillOut={status === "picked_up"} /></div>
          )}
          <Row label="Odometer in" value={b.odometer_in !== null ? `${b.odometer_in} km (${Number(b.odometer_in) - Number(b.odometer_out)} km travelled)` : "—"} />
          <Row label="Fuel full" value={yesNo(b.fuel_full)} />
          <Row label="Bus cleaned" value={yesNo(b.bus_cleaned)} />
          <Row label="Damage" value={b.damage_notes as string} />
          {!!b.damage_photo_url && (
            <Row label="Damage photo" value={<a href={b.damage_photo_url as string} target="_blank" rel="noreferrer" className="text-brand-blue underline">View photo</a>} />
          )}
        </SectionCard>
      )}

      {/* Hirer pick-up / drop-off photos */}
      {trip && (status === "picked_up" || status === "returned" || trip.checks.check_in || trip.checks.check_out) && <TripCard trip={trip} />}

      {/* Timeline */}
      <SectionCard title="Timeline">
        <Row label="Booking created" value={fmtDateTime(b.created_at)} />
        <Row label="Conditions accepted" value={!b.conditions_accepted_at ? "Not yet" : `${fmtDateTime(b.conditions_accepted_at)}${b.conditions_version ? ` (version ${b.conditions_version})` : ""}`} />
        {!!b.cancelled_at && (
          <Row label="Cancelled" value={`${fmtDateTime(b.cancelled_at)}${b.cancelled_by ? ` by ${b.cancelled_by}` : ""}${b.cancellation_reason ? `: ${b.cancellation_reason}` : ""}`} />
        )}
      </SectionCard>

      {/* Emails */}
      <SectionCard title="Emails">
        {emails.length === 0 && <p className="py-3 text-sm text-[#5E6470]">No emails recorded.</p>}
        {emails.map((e, i) => (
          <div key={i} className="py-2.5 border-b border-[#F0F1F4] last:border-0 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className={EMAIL_STATUS_CLS[e.status as string] ?? "badge-blue"}>{String(e.status).replace("_", " ")}</span>
              <span className="font-semibold">{e.subject as string}</span>
            </div>
            <p className="text-[#5E6470]">To {e.to_address as string} · {fmtDateTime(e.created_at)}</p>
            {!!e.error && <p className="text-red-700">{e.error as string}</p>}
          </div>
        ))}
      </SectionCard>

      {/* Audit */}
      <SectionCard title="History">
        {audit.length === 0 && <p className="py-3 text-sm text-[#5E6470]">No history recorded.</p>}
        {audit.map((a, i) => (
          <Row
            key={i}
            label={fmtDateTime(a.created_at)}
            value={<><span className="font-semibold">{AUDIT_LABELS[a.action as string] ?? (a.action as string)}</span>{a.action === "key_changed" && `: ${keyChange(a.details)}`} by {a.actor_label as string}</>}
          />
        ))}
      </SectionCard>
    </div>
  );
}

function CheckRows({ c, label }: { c: TripCheck | undefined; label: string }) {
  if (!c) return <Row label={label} value={<span className="text-[#B42318] font-semibold">Not done</span>} />;
  return (
    <>
      <Row label={label} value={`${fmtDateTime(c.createdAt)}${c.source === "hirer" ? "" : ` (${c.source})`}`} />
      <Row label="Odometer" value={c.odometer !== null ? `${c.odometer.toLocaleString("en-AU")} km` : "—"} />
      {c.kind === "check_out" && <Row label="Fuel full" value={yesNo(c.fuelFull)} />}
      {c.kind === "check_out" && <Row label="Clean" value={yesNo(c.busCleaned)} />}
      <Row label="Damage" value={c.damageReported ? <span className="text-[#B42318] font-semibold">Yes: {c.damageNotes}</span> : "None reported"} />
    </>
  );
}

function TripCard({ trip }: { trip: StaffTripView }) {
  const groups = (["check_in", "check_out"] as const).map((k) => ({ k, photos: trip.photos.filter((p) => p.kind === k) }));
  return (
    <SectionCard title="Hirer pick-up and drop-off photos">
      <CheckRows c={trip.checks.check_in} label="Picked up" />
      <CheckRows c={trip.checks.check_out} label="Dropped off" />
      <Row label="Km used" value={trip.kmUsed !== null ? `${trip.kmUsed.toLocaleString("en-AU")} km` : "—"} />
      {groups.map(({ k, photos }) =>
        photos.length === 0 ? null : (
          <div key={k} className="py-3 border-b border-[#F0F1F4] last:border-0">
            <p className="text-xs font-semibold text-[#5E6470] uppercase tracking-wide mb-2">{k === "check_in" ? "Pick-up photos" : "Drop-off photos"}</p>
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
              {photos.map((p) => (
                <a key={p.id} href={`/api/staff/trip-photo/${p.id}`} target="_blank" rel="noreferrer" className="block">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/api/staff/trip-photo/${p.id}`} alt={`${PHOTO_LABELS[p.slot]?.title} (${k === "check_in" ? "pick-up" : "drop-off"})`} loading="lazy"
                    className="w-full aspect-square object-cover rounded-lg border border-[#DDE1EA]" />
                  <span className="text-xs text-[#5E6470]">{PHOTO_LABELS[p.slot]?.title}</span>
                </a>
              ))}
            </div>
          </div>
        ),
      )}
      {trip.photosExpired && <p className="py-3 text-sm text-[#5E6470]">Photos were deleted {PHOTO_RETENTION_DAYS} days after the return (no damage reported).</p>}
      {trip.photos.length > 0 && <p className="py-3 text-xs text-[#5E6470]">Photos are deleted {PHOTO_RETENTION_DAYS} days after the return unless damage was reported. Click a photo to open it full size.</p>}
    </SectionCard>
  );
}
