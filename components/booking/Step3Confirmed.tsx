"use client";

import type { BookingResult } from "./BookingWizard";
import { fmtIsoDateLong, fmtWallTime } from "@/lib/time";
import type { StaffSource } from "@/lib/validation/booking";
import { TO_BE_CONFIRMED } from "@/lib/payment";
import { BUS_PARKING, RETURN_INSTRUCTION } from "@/lib/site";
import { keyCollection, keyCollectionText, keyPickupText, type HireWindows } from "@/lib/hours";

export default function Step3Confirmed({ result, staffSource, windows }: { result: BookingResult; staffSource?: StaffSource; windows: HireWindows }) {
  const staffMode = !!staffSource;
  const backHref = staffSource === "waw" ? "/coordinator?section=bookings&source=waw"
    : staffSource ? `/admin?section=bookings&source=${staffSource}` : "/";
  const { reference, amountDue, category, isInvoicedOrg, startDate, endDate, pickupTime, returnTime, destination, zoneName, contactEmail, pickupPlace } = result;

  const pending = result.detailsPending === true;
  const paymentText = pending && zoneName === TO_BE_CONFIRMED && category !== "c"
    ? "Worked out once we know where they're going."
    : category === "c"
    ? "There's nothing to pay for this booking."
    : isInvoicedOrg
    ? "Your organisation will be invoiced. Nothing to pay at pick-up."
    : `$${amountDue} (${category === "a" ? "community" : "standard"} rate), paid at WAW when you pick up the key.`;

  const key = keyCollection(windows, startDate, pickupTime);
  const earlyKey = key?.early ? key : null;
  const place = pickupPlace ? `${pickupPlace.name}, ${pickupPlace.address}` : "WAW Credit Union, Myrtleford";
  const nextSteps: React.ReactNode[] = [
    ...(pending ? [<><strong>Some details are still missing.</strong> Open this booking on the Today page and choose &quot;Fill in the rest&quot; when the hirer comes in, or sooner if they call back. The key can&apos;t be handed over until it&apos;s done.</>] : []),
    staffMode
      ? `The confirmation went to ${contactEmail}, with a private link to change or cancel. Give the hirer the reference above.`
      : `A confirmation email has been sent to ${contactEmail}. It has your booking details and a link to change or cancel.`,
    earlyKey
      ? <>WAW is closed at your pick-up time, so {staffMode ? "the hirer gets" : "get"} the key beforehand: <strong>{result.keyPickup ? keyPickupText(result.keyPickup) : keyCollectionText(earlyKey)}</strong>, from WAW staff at {place}. Please bring the driver&apos;s licence.</>
      : <>Pick up the key on <strong>{fmtIsoDateLong(startDate)}</strong> at <strong>{fmtWallTime(pickupTime)}</strong> from WAW staff at {place}. Please bring the driver&apos;s licence.</>,
    <>Collect the bus from <strong>{BUS_PARKING.name}, {BUS_PARKING.address}</strong>{earlyKey ? <> from <strong>{fmtIsoDateLong(startDate)}, {fmtWallTime(pickupTime)}</strong></> : null}.</>,
    `Drop the bus off with a full tank and clean inside. ${RETURN_INSTRUCTION}`,
  ];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <div className="card" style={{ textAlign: "center", padding: "36px 24px" }}>
        <h1 style={{ fontSize: 36, lineHeight: 1.1 }}>{staffMode ? "Booked" : "You're booked"}</h1>
        <p style={{ color: "var(--d-ink-2)", marginTop: 12 }}>Booking reference</p>
        <p className="wiz-done-ref">{reference}</p>
        <p style={{ color: "var(--d-ink-2)", marginTop: 14, fontSize: 17 }}>
          {staffMode ? "Give this to the hirer." : "Keep this. Staff will ask for it."}
        </p>
      </div>

      <div className="card">
        <h2 className="wiz-h2" style={{ marginBottom: 8 }}>Your booking</h2>
        <dl className="wiz-rows">
          {[
            { label: "Pick up", value: `${fmtIsoDateLong(startDate)}, ${fmtWallTime(pickupTime)}` },
            { label: "Drop-off", value: `${fmtIsoDateLong(endDate)}, ${fmtWallTime(returnTime)}` },
            { label: "Going to", value: destination === zoneName ? destination : `${destination} (${zoneName})` },
            { label: "Cost", value: paymentText },
          ].map(({ label, value }) => (
            <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
          ))}
        </dl>
      </div>

      <div className="card">
        <h2 className="wiz-h2" style={{ marginBottom: 16 }}>What happens next</h2>
        <ol className="wiz-next">
          {nextSteps.map((step, i) => (
            <li key={i}><span className="n" aria-hidden="true">{i + 1}</span><p>{step}</p></li>
          ))}
        </ol>
      </div>

      <a href={backHref} className="btn-secondary" style={{ alignSelf: "flex-start" }}>
        {staffMode ? "Back to bookings" : "Back to the home page"}
      </a>
    </div>
  );
}
