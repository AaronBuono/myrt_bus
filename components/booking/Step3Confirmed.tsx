"use client";

import type { BookingResult } from "./BookingWizard";
import { fmtIsoDateLong, fmtWallTime } from "@/lib/time";
import type { StaffSource } from "@/lib/validation/booking";
import { BUS_PARKING, RETURN_INSTRUCTION } from "@/lib/site";
import { CheckCircleIcon, Notice, ArrowLeftIcon } from "@/components/pub/Icons";

export default function Step3Confirmed({ result, staffSource }: { result: BookingResult; staffSource?: StaffSource }) {
  const staffMode = !!staffSource;
  const backHref = staffSource === "waw" ? "/coordinator?section=bookings&source=waw"
    : staffSource ? `/admin?section=bookings&source=${staffSource}` : "/";
  const { reference, amountDue, category, isInvoicedOrg, startDate, endDate, pickupTime, returnTime, destination, zoneName, contactEmail, pickupPlace } = result;

  const payment: { tone: "green" | "amber" | "blue"; text: string } =
    category === "c" ? { tone: "green", text: "No payment required." }
    : isInvoicedOrg ? { tone: "blue", text: "Your organisation will be invoiced. No payment is needed at pickup." }
    : { tone: "amber", text: `Amount due at pickup: $${amountDue}, paid at WAW.` };

  const place = pickupPlace ? `${pickupPlace.name}, ${pickupPlace.address}` : "WAW Credit Union, Myrtleford";
  const nextSteps: React.ReactNode[] = [
    staffMode
      ? `The confirmation went to ${contactEmail}, with a private link to change or cancel. Give the hirer the reference above.`
      : `We've emailed your confirmation to ${contactEmail}. It has your booking details and a link to change or cancel.`,
    <>Pick up the key on <strong>{fmtIsoDateLong(startDate)}</strong> at <strong>{fmtWallTime(pickupTime)}</strong> from WAW staff at {place}. Please bring the driver&apos;s licence.</>,
    <>Collect the bus from <strong>{BUS_PARKING.name}, {BUS_PARKING.address}</strong>.</>,
    `Return the bus with a full tank and clean inside. ${RETURN_INSTRUCTION}`,
  ];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 28 }}>
      <div>
        <p style={{ display: "flex", alignItems: "center", gap: 10, color: "var(--green)", fontWeight: 700, marginBottom: 8 }}>
          <CheckCircleIcon size={28} /> Booking confirmed
        </p>
        <h1 className="pub-h1" style={{ fontSize: "clamp(30px, 5vw, 40px)" }}>{staffMode ? "The bus is booked" : "You're booked"}</h1>
      </div>

      <div className="pub-notice pub-notice-blue" style={{ padding: "20px 22px" }}>
        <div>
          <p className="pub-muted">Booking reference</p>
          <p className="pub-num" style={{ fontSize: 34, fontWeight: 700, color: "var(--navy)", letterSpacing: "0.06em", lineHeight: 1.2 }}>{reference}</p>
          <p className="pub-muted pub-small" style={{ marginTop: 4 }}>{staffMode ? "Give this to the hirer." : "Keep this handy. WAW staff will ask for it."}</p>
        </div>
      </div>

      <Notice tone={payment.tone}><p style={{ fontWeight: 700 }}>{payment.text}</p></Notice>

      <section aria-labelledby="summary-h">
        <h2 id="summary-h" className="pub-h3" style={{ marginBottom: 12 }}>Your booking</h2>
        <dl className="pub-summary">
          <div><dt>Pick up</dt><dd>{fmtIsoDateLong(startDate)}, {fmtWallTime(pickupTime)}</dd></div>
          <div><dt>Return</dt><dd>{fmtIsoDateLong(endDate)}, {fmtWallTime(returnTime)}</dd></div>
          <div><dt>Destination</dt><dd>{destination} ({zoneName})</dd></div>
        </dl>
      </section>

      <section aria-labelledby="next-h">
        <h2 id="next-h" className="pub-h3" style={{ marginBottom: 16 }}>What happens next</h2>
        <ol className="home-steps" style={{ gridTemplateColumns: "1fr" }}>
          {nextSteps.map((step, i) => (
            <li key={i}>
              <span className="home-step-num" aria-hidden>{i + 1}</span>
              <p style={{ paddingTop: 10 }}>{step}</p>
            </li>
          ))}
        </ol>
      </section>

      <div className="wiz-actions">
        {!staffMode && <button type="button" className="pub-btn pub-btn-outline" onClick={() => window.print()}>Print this page</button>}
        <a href={backHref} className="pub-btn pub-btn-outline"><ArrowLeftIcon /> {staffMode ? "Back to bookings" : "Back to home"}</a>
      </div>
    </div>
  );
}
