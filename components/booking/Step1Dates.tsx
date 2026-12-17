"use client";

import { useState } from "react";
import type { PricingZone } from "@/lib/queries/home";
import DateRangePicker from "./DateRangePicker";

interface Props {
  zones: PricingZone[];
  unavailableDates: string[];
  closedWeekdays: number[];
  selectedDates: string[];
  setSelectedDates: (d: string[]) => void;
  zoneId: string;
  setZoneId: (id: string) => void;
  onNext: () => void;
}

export default function Step1Dates({
  zones, unavailableDates, closedWeekdays,
  selectedDates, setSelectedDates, zoneId, setZoneId, onNext,
}: Props) {
  const days = selectedDates.length;
  const selectedZone = zones.find((z) => z.id === zoneId);
  // Standard rate; the community rate needs a customer code, entered on the next step.
  const estimate = selectedZone && days > 0
    ? selectedZone.rateB * days
    : null;
  const [problem, setProblem] = useState<string | null>(null);

  function next() {
    if (days === 0) { setProblem("Choose your pick-up and drop-off days on the calendar first."); return; }
    if (zoneId === "") { setProblem("Choose where you're going."); return; }
    setProblem(null);
    onNext();
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 28 }}>
      <section aria-labelledby="dates-title">
        <h2 id="dates-title" className="wiz-h2">When do you need the bus?</h2>
        <p className="wiz-sub">Tap your pick-up day, then your return day.</p>
        <DateRangePicker
          unavailableDates={unavailableDates}
          closedWeekdays={closedWeekdays}
          selectedDates={selectedDates}
          setSelectedDates={(d) => { setSelectedDates(d); setProblem(null); }}
        />
      </section>

      <section aria-labelledby="zone-title">
        <h2 id="zone-title" className="wiz-h2">Where are you going?</h2>
        <p className="wiz-sub">The price is per day and depends on how far you go. Community groups with a customer code pay the lower community rate.</p>
        <div className="wiz-zones" role="radiogroup" aria-labelledby="zone-title">
          {zones.map((z) => (
            <button type="button" key={z.id} role="radio" aria-checked={zoneId === z.id}
              onClick={() => { setZoneId(z.id); setProblem(null); }}
              className={`zone-btn${zoneId === z.id ? " zone-btn-active" : ""}`}>
              <span className="zone-dot" aria-hidden="true" />
              <span>
                <span className="zone-name">{z.zoneName}</span>
                {z.examples && <span className="zone-eg">{z.examples}</span>}
              </span>
              <span className="zone-rate">
                ${z.rateB} <small>a day</small>
                <small style={{ display: "block", fontWeight: 400 }}>${z.rateA} with a code</small>
              </span>
            </button>
          ))}
        </div>
      </section>

      {estimate !== null && (
        <div className="wiz-total" aria-live="polite">
          <span>
            <span style={{ display: "block", fontWeight: 600 }}>Estimated cost</span>
            <span style={{ color: "var(--d-ink-2)", fontSize: 17 }}>
              {days} day{days !== 1 ? "s" : ""}, {selectedZone?.zoneName}, standard rate.
              {selectedZone && <> ${selectedZone.rateA * days} with a customer code.</>} Paid when you pick up the key.
            </span>
          </span>
          <span className="amt">${estimate}</span>
        </div>
      )}

      <div>
        {problem && <p role="alert" className="wiz-problem" style={{ marginBottom: 12 }}>{problem}</p>}
        <button type="button" onClick={next} className="btn-primary" style={{ width: "100%" }}>Continue</button>
      </div>
    </div>
  );
}
