"use client";

import type { PricingZone } from "@/lib/queries/home";
import { useState } from "react";
import DateRangePicker from "./DateRangePicker";
import { AlertIcon, ArrowRightIcon } from "@/components/pub/Icons";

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
  const [problem, setProblem] = useState<string | null>(null);
  const days = selectedDates.length;
  const selectedZone = zones.find((z) => z.id === zoneId);
  const estimate = selectedZone && days > 0
    ? selectedZone.ratePerDay * days
    : null;

  // The button always looks ready: a greyed-out button doesn't say what's missing.
  function next() {
    if (days === 0) { setProblem("Choose your pick-up and return days on the calendar first."); document.getElementById("step1-dates")?.scrollIntoView({ block: "start" }); return; }
    if (!zoneId) { setProblem("Choose where you're going, so we can work out the price."); document.getElementById("step1-zone")?.scrollIntoView({ block: "start" }); return; }
    setProblem(null);
    onNext();
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 32 }}>
      <section id="step1-dates" aria-labelledby="dates-h" style={{ scrollMarginTop: 90 }}>
        <h2 id="dates-h" className="pub-h3" style={{ marginBottom: 12 }}>When do you need the bus?</h2>
        <DateRangePicker
          unavailableDates={unavailableDates}
          closedWeekdays={closedWeekdays}
          selectedDates={selectedDates}
          setSelectedDates={(d) => { setProblem(null); setSelectedDates(d); }}
        />
      </section>

      <fieldset id="step1-zone" style={{ border: 0, padding: 0, margin: 0, minWidth: 0, scrollMarginTop: 90 }}>
        <legend className="pub-h3" style={{ marginBottom: 4, padding: 0 }}>Where are you going?</legend>
        <p className="pub-muted" style={{ marginBottom: 12 }}>The daily price depends on how far you go.</p>
        <div className="zone-grid">
          {zones.map((z) => (
            <label key={z.id} className="pub-choice">
              <input type="radio" name="zone" value={z.id} checked={zoneId === z.id} onChange={() => { setProblem(null); setZoneId(z.id); }} />
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: "block", fontWeight: 700 }}>{z.zoneName}</span>
                {z.examples && <span className="pub-muted pub-small" style={{ display: "block" }}>{z.examples}</span>}
              </span>
              <span className="pub-num" style={{ fontWeight: 700, whiteSpace: "nowrap" }}>${z.ratePerDay}<span className="pub-muted" style={{ fontWeight: 400, fontSize: 16 }}> a day</span></span>
            </label>
          ))}
        </div>
      </fieldset>

      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        {estimate !== null && (
          <div className="pub-notice pub-notice-amber">
            <div>
              <p style={{ fontSize: 16, color: "var(--ink-2)" }}>Estimated cost, paid when you pick up the key</p>
              <p className="pub-num" style={{ fontSize: 30, fontWeight: 700, lineHeight: 1.2 }}>${estimate}</p>
              <p style={{ fontSize: 16, color: "var(--ink-2)" }}>{days} day{days !== 1 ? "s" : ""} at ${selectedZone?.ratePerDay} a day ({selectedZone?.zoneName})</p>
            </div>
          </div>
        )}
        {problem && (
          <div className="pub-notice pub-notice-red" role="alert">
            <AlertIcon />
            <p style={{ fontWeight: 700 }}>{problem}</p>
          </div>
        )}
        <button type="button" onClick={next} className="pub-btn pub-btn-block">
          Continue to your details <ArrowRightIcon />
        </button>
      </div>
    </div>
  );
}
