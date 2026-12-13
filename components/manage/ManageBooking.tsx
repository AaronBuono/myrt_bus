"use client";

import { useState } from "react";
import Link from "next/link";
import type { ManageableBooking } from "@/lib/queries/booking";
import DateRangePicker from "@/components/booking/DateRangePicker";
import TimeSelect from "@/components/booking/TimeSelect";
import { periodSchema, fieldErrors } from "@/lib/validation/booking";
import { closedWeekdays, pickupWindow, hireWindowError, type HireWindows } from "@/lib/hours";
import { fmtDateTime, fmtIsoDateLong, fmtWallTime, daysInclusive } from "@/lib/time";
import { AlertIcon, CheckCircleIcon, ArrowLeftIcon, Notice } from "@/components/pub/Icons";

type View = "overview" | "change" | "confirm-cancel" | "cancelled" | "changed";

interface Props {
  token: string;
  booking: ManageableBooking;
  unavailableDates: string[];
  windows: HireWindows;
  lockedReason: string | null;
  contactEmail: string | null;
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return <div><dt>{label}</dt><dd>{value}</dd></div>;
}

export default function ManageBooking({ token, booking, unavailableDates, windows, lockedReason, contactEmail }: Props) {
  const [view, setView] = useState<View>("overview");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Change-dates state, starting from the current booking
  const [selectedDates, setSelectedDates] = useState<string[]>(() => {
    const out: string[] = [];
    const n = daysInclusive(booking.startDate, booking.endDate);
    const [y, m, d] = booking.startDate.split("-").map(Number);
    for (let i = 0; i < n; i++) {
      const dt = new Date(y, m - 1, d + i);
      out.push(`${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`);
    }
    return out;
  });
  const [pickupTime, setPickupTime] = useState(booking.pickupTime);
  const [returnTime, setReturnTime] = useState(booking.returnTime);
  const [newRef, setNewRef] = useState<string | null>(null);

  const sorted = [...selectedDates].sort();
  const startDate = sorted[0];
  const endDate = sorted[sorted.length - 1];
  const days = selectedDates.length;
  const pick = startDate ? pickupWindow(windows, startDate) : null;
  const newAmount = booking.category === "c" ? 0 : booking.ratePerDay * days;

  const contactLine = contactEmail ? (
    <>Please contact the Alpine Community Bus team at <a href={`mailto:${contactEmail}`} className="pub-link" style={{ overflowWrap: "anywhere" }}>{contactEmail}</a>.</>
  ) : (
    <>Please contact the Alpine Community Bus team.</>
  );

  async function post(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/manage/${token}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Something went wrong. Please try again.");
        return null;
      }
      return data;
    } catch {
      setError("Something went wrong. Please check your connection and try again.");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function confirmChange() {
    const payload = { startDate, endDate, pickupTime, returnTime };
    const parsed = periodSchema.safeParse(payload);
    if (!parsed.success) {
      setError(Object.values(fieldErrors(parsed.error))[0] ?? "Please check the new dates and times.");
      return;
    }
    const outside = hireWindowError(payload, windows);
    if (outside) {
      setError(outside.message);
      return;
    }
    const data = await post({ action: "modify", ...payload });
    if (data) {
      setNewRef(data.reference);
      setView("changed");
    }
  }

  async function confirmCancel() {
    const data = await post({ action: "cancel" });
    if (data) setView("cancelled");
  }

  const errorBox = error && (
    <div role="alert" className="pub-notice pub-notice-red">
      <AlertIcon />
      <p style={{ fontWeight: 700 }}>{error}</p>
    </div>
  );

  if (view === "cancelled") {
    return (
      <div style={{ maxWidth: 640, margin: "0 auto", display: "flex", flexDirection: "column", gap: 20 }}>
        <p style={{ display: "flex", alignItems: "center", gap: 10, color: "var(--green)", fontWeight: 700 }}><CheckCircleIcon size={28} /> Done</p>
        <h2 className="pub-h2">Booking cancelled</h2>
        <p>{`${booking.reference} has been cancelled and we've emailed you a confirmation. This link no longer works.`}</p>
        <div><Link href="/book" className="pub-btn">Make a new booking</Link></div>
      </div>
    );
  }

  if (view === "changed") {
    return (
      <div style={{ maxWidth: 640, margin: "0 auto", display: "flex", flexDirection: "column", gap: 20 }}>
        <p style={{ display: "flex", alignItems: "center", gap: 10, color: "var(--green)", fontWeight: 700 }}><CheckCircleIcon size={28} /> Done</p>
        <h2 className="pub-h2">Your new dates are booked</h2>
        <div className="pub-notice pub-notice-blue" style={{ padding: "20px 22px" }}>
          <div>
            <p className="pub-muted">New booking reference</p>
            <p className="pub-num" style={{ fontSize: 34, fontWeight: 700, color: "var(--navy)", letterSpacing: "0.06em", lineHeight: 1.2 }}>{newRef}</p>
          </div>
        </div>
        <dl className="pub-summary">
          <SummaryRow label="Pick up" value={`${fmtIsoDateLong(startDate)}, ${fmtWallTime(pickupTime)}`} />
          <SummaryRow label="Return" value={`${fmtIsoDateLong(endDate)}, ${fmtWallTime(returnTime)}`} />
        </dl>
        <p className="pub-muted">
          We&apos;ve emailed a new confirmation with a new link. Your old reference ({booking.reference}) and this link no longer work.
        </p>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24, maxWidth: view === "change" ? 900 : 640, margin: "0 auto" }}>
      {/* Current booking */}
      <section aria-labelledby="current-h">
        <div className="pub-notice pub-notice-blue" style={{ padding: "18px 22px", marginBottom: 16 }}>
          <div>
            <p id="current-h" className="pub-muted">Booking reference</p>
            <p className="pub-num" style={{ fontSize: 30, fontWeight: 700, color: "var(--navy)", letterSpacing: "0.06em", lineHeight: 1.2 }}>{booking.reference}</p>
          </div>
        </div>
        <dl className="pub-summary">
          <SummaryRow label="Name" value={booking.contactName} />
          <SummaryRow label="Pick up" value={fmtDateTime(booking.pickupAt)} />
          <SummaryRow label="Return" value={fmtDateTime(booking.returnAt)} />
          <SummaryRow label="Destination" value={`${booking.destination} (${booking.zoneName})`} />
        </dl>
      </section>

      {lockedReason && (
        <Notice tone="amber"><p>{lockedReason} {contactLine}</p></Notice>
      )}

      {!lockedReason && view === "overview" && (
        <div className="wiz-actions">
          <button type="button" className="pub-btn" onClick={() => { setError(null); setView("change"); }}>Change dates</button>
          <button type="button" className="pub-btn pub-btn-danger" onClick={() => { setError(null); setView("confirm-cancel"); }}>
            Cancel booking
          </button>
        </div>
      )}

      {!lockedReason && view === "confirm-cancel" && (
        <div className="pub-panel" style={{ borderColor: "#F3B8B2", borderWidth: 2 }}>
          <h2 className="pub-h3" style={{ marginBottom: 8 }}>Cancel this booking?</h2>
          <p style={{ marginBottom: 20 }}>
            {`Your booking for ${fmtDateTime(booking.pickupAt)} will be cancelled. This can't be undone: the bus will be released for others to book, and this link will stop working.`}
          </p>
          {errorBox}
          <div className="wiz-actions" style={{ marginTop: error ? 16 : 0 }}>
            <button type="button" disabled={busy} onClick={confirmCancel} className="pub-btn pub-btn-danger-solid">
              {busy ? "Cancelling..." : "Yes, cancel my booking"}
            </button>
            <button type="button" disabled={busy} onClick={() => setView("overview")} className="pub-btn pub-btn-outline">
              No, keep my booking
            </button>
          </div>
        </div>
      )}

      {!lockedReason && view === "change" && (
        <>
          <Notice tone="blue">
            <p>
              Pick your new dates below. You&apos;ll get a <strong>new booking reference</strong> and a new confirmation email.
              Your current reference and this link will stop working.
            </p>
          </Notice>
          <DateRangePicker unavailableDates={unavailableDates} selectedDates={selectedDates} setSelectedDates={setSelectedDates} closedWeekdays={closedWeekdays(windows)} />
          <div className="pub-panel">
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 16 }}>
              <div>
                <label htmlFor="pickupTime" className="pub-label">Pick-up time{startDate ? `, ${fmtIsoDateLong(startDate)}` : ""}</label>
                <TimeSelect id="pickupTime" value={pickupTime} onChange={setPickupTime} from={pick?.from} to={pick?.to} />
              </div>
              <div>
                <label htmlFor="returnTime" className="pub-label">Return time{endDate ? `, ${fmtIsoDateLong(endDate)}` : ""}</label>
                <TimeSelect id="returnTime" value={returnTime} onChange={setReturnTime} from={windows.returnFrom} to={windows.returnTo} />
              </div>
            </div>
            {days > 0 && (
              <p className="pub-muted" style={{ marginTop: 16 }}>
                {days} day{days !== 1 ? "s" : ""}.{" "}
                {booking.category === "c"
                  ? "No charge."
                  : booking.isInvoicedOrg
                    ? "Your organisation will be invoiced."
                    : <>Amount due at pickup: <strong className="pub-num" style={{ color: "var(--ink)" }}>${newAmount}</strong></>}
              </p>
            )}
          </div>
          {errorBox}
          <div className="wiz-actions">
            <button type="button" disabled={busy || days === 0} onClick={confirmChange} className="pub-btn">
              {busy ? "Saving..." : "Confirm new dates"}
            </button>
            <button type="button" disabled={busy} onClick={() => setView("overview")} className="pub-btn pub-btn-outline"><ArrowLeftIcon /> Back</button>
          </div>
        </>
      )}
    </div>
  );
}
