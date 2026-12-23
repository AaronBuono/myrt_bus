"use client";

import { useState } from "react";
import Link from "next/link";
import { CONTACT_PATH } from "@/lib/site";
import type { ManageableBooking } from "@/lib/queries/booking";
import DateRangePicker from "@/components/booking/DateRangePicker";
import TimeSelect from "@/components/booking/TimeSelect";
import { periodSchema, fieldErrors } from "@/lib/validation/booking";
import { pickupWindow, hireWindowError, checkKeyPickup, type HireWindows } from "@/lib/hours";
import { keyIsFree, keyShortage, keySpan, type KeySupply } from "@/lib/key-supply";
import KeyPickupPicker from "@/components/booking/KeyPickupPicker";
import { fmtDateTime, fmtIsoDateLong, fmtWallTime, daysInclusive, nowInMelbourne } from "@/lib/time";

type View = "overview" | "change" | "confirm-cancel" | "cancelled" | "changed";

interface Props {
  token: string;
  booking: ManageableBooking;
  unavailableDates: string[];
  windows: HireWindows;
  /** Without this booking's own key. */
  keySupply: KeySupply;
  lockedReason: string | null;
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return <div><dt>{label}</dt><dd>{value}</dd></div>;
}

export default function ManageBooking({ token, booking, unavailableDates, windows, keySupply, lockedReason }: Props) {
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
  const [keyPickup, setKeyPickup] = useState("");
  const [newRef, setNewRef] = useState<string | null>(null);

  const sorted = [...selectedDates].sort();
  const startDate = sorted[0];
  const endDate = sorted[sorted.length - 1];
  const days = selectedDates.length;
  const pick = startDate ? pickupWindow(windows, startDate) : null;
  const period = { startDate: startDate ?? "", endDate: endDate ?? "", pickupTime, returnTime };
  const noKey = keyShortage(keySupply, period, { keyPickup: keyPickup.split("T")[1] ? keyPickup : null, now: nowInMelbourne() });
  const newAmount = booking.category === "c" ? 0 : booking.ratePerDay * days;

  const contactLine = (
    <>Please <Link href={`${CONTACT_PATH}?ref=${encodeURIComponent(booking.reference)}`} className="d-link">send us a message</Link>.</>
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
    const outside = hireWindowError(payload, windows, nowInMelbourne());
    if (outside) {
      setError(outside.message);
      return;
    }
    if (noKey) {
      setError(noKey);
      return;
    }
    const keyCheck = checkKeyPickup(windows, payload, keyPickup, { required: true, now: nowInMelbourne() });
    if (!keyCheck.ok) {
      setError(keyCheck.message);
      return;
    }
    const data = await post({ action: "modify", ...payload, keyPickup });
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
    <div role="alert" className="wiz-errors">
      <p style={{ fontWeight: 700 }}>{error}</p>
    </div>
  );

  if (view === "cancelled") {
    return (
      <div className="card" style={{ textAlign: "center", padding: "40px 24px" }}>
        <h2 className="wiz-h2" style={{ fontSize: 32, marginBottom: 12 }}>Booking cancelled</h2>
        <p style={{ color: "var(--d-ink-2)" }}>
          {`${booking.reference} has been cancelled and we've emailed you a confirmation. This link no longer works.`}
        </p>
        <Link href="/book" className="btn-primary" style={{ marginTop: 24 }}>Make a new booking</Link>
      </div>
    );
  }

  if (view === "changed") {
    return (
      <div className="card" style={{ textAlign: "center", padding: "40px 24px" }}>
        <h2 className="wiz-h2" style={{ fontSize: 32, marginBottom: 8 }}>Your new dates are booked</h2>
        <p style={{ color: "var(--d-ink-2)" }}>New booking reference</p>
        <p className="wiz-done-ref">{newRef}</p>
        <p style={{ fontWeight: 600, marginTop: 20 }}>
          {fmtIsoDateLong(startDate)}, {fmtWallTime(pickupTime)} to {fmtIsoDateLong(endDate)}, {fmtWallTime(returnTime)}
        </p>
        <p style={{ color: "var(--d-ink-2)", marginTop: 12 }}>
          We&apos;ve emailed a new confirmation with a new link. Your old reference ({booking.reference}) and this link no longer work.
        </p>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      {/* Current booking */}
      <div className="card">
        <p style={{ color: "var(--d-ink-2)", fontSize: 17 }}>Booking reference</p>
        <p style={{ font: "700 30px var(--d-serif)", color: "var(--d-navy)", letterSpacing: "0.06em", margin: "2px 0 8px" }}>{booking.reference}</p>
        <dl className="wiz-rows">
          <SummaryRow label="Name" value={booking.contactName} />
          <SummaryRow label="Pick up" value={fmtDateTime(booking.pickupAt)} />
          <SummaryRow label="Drop-off" value={fmtDateTime(booking.returnAt)} />
          <SummaryRow label="Going to" value={booking.destination === booking.zoneName ? booking.destination : `${booking.destination} (${booking.zoneName})`} />
        </dl>
      </div>

      {lockedReason && (
        <div className="wiz-summary">
          <p>{lockedReason} {contactLine}</p>
        </div>
      )}

      {!lockedReason && view === "overview" && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12 }}>
          <button type="button" className="btn-primary" onClick={() => { setError(null); setView("change"); }}>Change dates</button>
          <button type="button" className="btn-secondary btn-danger" onClick={() => { setError(null); setView("confirm-cancel"); }}>
            Cancel booking
          </button>
        </div>
      )}

      {!lockedReason && view === "confirm-cancel" && (
        <div className="card" style={{ borderColor: "#A61B1B", borderWidth: 2 }}>
          <h2 className="wiz-h2" style={{ marginBottom: 8 }}>Cancel this booking?</h2>
          <p style={{ color: "var(--d-ink-2)", marginBottom: 20 }}>
            This can&apos;t be undone. The bus will be released for others to book, and this link will stop working.
          </p>
          {errorBox}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12, marginTop: error ? 16 : 0 }}>
            <button type="button" disabled={busy} onClick={confirmCancel} className="btn-primary" style={{ background: "#A61B1B" }}>
              {busy ? "Cancelling…" : "Yes, cancel my booking"}
            </button>
            <button type="button" disabled={busy} onClick={() => setView("overview")} className="btn-secondary">
              No, keep my booking
            </button>
          </div>
        </div>
      )}

      {!lockedReason && view === "change" && (
        <>
          <div className="wiz-summary">
            <p>
              Pick your new dates below. You&apos;ll get a <strong>new booking reference</strong> and a new confirmation email.
              Your current reference and this link will stop working.
            </p>
          </div>
          <DateRangePicker unavailableDates={unavailableDates} selectedDates={selectedDates} setSelectedDates={setSelectedDates} />
          <div className="card">
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 16 }}>
              <div>
                <label htmlFor="pickupTime" className="field-label">Pick-up time{startDate ? `, ${fmtIsoDateLong(startDate)}` : ""}</label>
                <TimeSelect id="pickupTime" value={pickupTime} onChange={setPickupTime} from={pick?.from} to={pick?.to} />
              </div>
              <div>
                <label htmlFor="returnTime" className="field-label">Drop-off time{endDate ? `, ${fmtIsoDateLong(endDate)}` : ""}</label>
                <TimeSelect id="returnTime" value={returnTime} onChange={setReturnTime} from={windows.returnFrom} to={windows.returnTo} />
              </div>
            </div>
            <div style={{ marginTop: 16 }}>
              <KeyPickupPicker windows={windows} startDate={startDate ?? ""} pickupTime={pickupTime} value={keyPickup} onChange={setKeyPickup}
                isFree={(k) => keyIsFree(keySupply, keySpan(keySupply.windows, period, k))} />
              {noKey && !error && <p className="wiz-key-early" role="alert">{noKey}</p>}
            </div>
            {days > 0 && (
              <p style={{ color: "var(--d-ink-2)", marginTop: 16 }}>
                {days} day{days !== 1 ? "s" : ""}.{" "}
                {booking.category === "c"
                  ? "No charge."
                  : booking.amountUnknown
                    ? "The cost is worked out when you pick up the key."
                  : booking.isInvoicedOrg
                    ? "Your organisation will be invoiced."
                    : <>Amount due at pickup: <strong style={{ color: "var(--d-ink)" }}>${newAmount}</strong></>}
              </p>
            )}
          </div>
          {errorBox}
          <div className="wiz-actions">
            <button type="button" disabled={busy} onClick={() => setView("overview")} className="btn-secondary">Back</button>
            <button type="button" disabled={busy || days === 0} onClick={confirmChange} className="btn-primary">
              {busy ? "Saving…" : "Confirm new dates"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
