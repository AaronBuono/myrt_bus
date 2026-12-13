"use client";

import { useState, useEffect } from "react";
import Step1Dates from "./Step1Dates";
import Step2Details from "./Step2Details";
import Step3Confirmed from "./Step3Confirmed";
import type { PricingZone } from "@/lib/queries/home";
import { closedWeekdays, type HireWindows } from "@/lib/hours";
import type { StaffSource } from "@/lib/validation/booking";

export interface BookingResult {
  reference: string;
  amountDue: number;
  category: "a" | "c";
  isInvoicedOrg: boolean;
  startDate: string;
  endDate: string;
  pickupTime: string;
  returnTime: string;
  destination: string;
  zoneName: string;
  contactEmail: string;
  /** Active pick-up location from Settings (bank record); null if none is set. */
  pickupPlace: { name: string; address: string } | null;
}

export interface ConditionsInfo {
  id: string;
  version: number;
  content: string;
}

interface Props {
  zones: PricingZone[];
  unavailableDates: string[];
  conditions: ConditionsInfo;
  /** Opening hours (pick-up) and the return window. */
  windows: HireWindows;
  /** Staff booking on a hirer's behalf: WAW counter (/coordinator), or an admin entering a paper booking or taking one (/admin). */
  staffSource?: StaffSource;
}

const STEPS = ["Dates and destination", "Your details", "Booked"];

export default function BookingWizard({ zones, unavailableDates, conditions, windows, staffSource }: Props) {
  const staffMode = !!staffSource;
  const [step, setStep] = useState(1);
  const [selectedDates, setSelectedDates] = useState<string[]>([]);
  const [zoneId, setZoneId] = useState<string>("");
  const [result, setResult] = useState<BookingResult | null>(null);

  useEffect(() => {
    history.replaceState({ step: 1 }, "");
    function onPopState(e: PopStateEvent) {
      const s = e.state?.step;
      if (typeof s === "number") setStep(s);
    }
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [step]);

  return (
    <div className="pub-vars">
      {/* Hidden on the confirmation step, which has its own h1 */}
      {step < 3 && (
        <div style={staffMode ? { background: "var(--navy)", color: "#fff", padding: "24px", borderRadius: 12 } : { borderBottom: "1px solid var(--line)", background: "var(--band)" }}>
          <div className={staffMode ? "" : "pub-narrow"} style={staffMode ? {} : { paddingTop: 32, paddingBottom: 24 }}>
            {staffMode ? (
              <>
                <h1 style={{ fontSize: 26, fontWeight: 700, color: "#fff", marginBottom: 4 }}>{staffSource === "paper" ? "Copy a paper booking" : "New booking for a hirer"}</h1>
                <p style={{ color: "rgba(255,255,255,0.9)", fontSize: 17 }}>
                  {staffSource === "paper"
                    ? "Enter the booking exactly as it is on the paper form. Opening-hours limits don't apply."
                    : <>Book the bus on someone else&apos;s behalf. Enter the hirer&apos;s details, not your own.</>}
                </p>
              </>
            ) : (
              <h1 className="pub-h1" style={{ fontSize: "clamp(30px, 5vw, 40px)" }}>Book the bus</h1>
            )}
            <p style={{ marginTop: staffMode ? 16 : 12, fontWeight: 700, fontSize: 18, color: staffMode ? "#fff" : "var(--ink)" }} aria-live="polite">
              Step {step} of 3: {STEPS[step - 1]}
            </p>
            <ol className="pub-steps" aria-hidden>
              {STEPS.map((label, i) => (
                <li key={label} data-state={step > i + 1 ? "done" : step === i + 1 ? "current" : "todo"} style={staffMode && step < i + 1 ? { background: "rgba(255,255,255,0.3)" } : staffMode ? { background: "#fff" } : undefined} />
              ))}
            </ol>
          </div>
        </div>
      )}

      {/* Step content */}
      <div style={{ maxWidth: step === 1 ? 900 : 720, margin: "0 auto", padding: staffMode ? "28px 0 64px" : "32px 20px 72px" }}>
        {step === 1 && (
          <Step1Dates
            zones={zones} unavailableDates={unavailableDates} closedWeekdays={closedWeekdays(windows)}
            selectedDates={selectedDates} setSelectedDates={setSelectedDates}
            zoneId={zoneId} setZoneId={setZoneId}
            onNext={() => { history.pushState({ step: 2 }, ""); setStep(2); }}
          />
        )}
        {step === 2 && (
          <Step2Details
            selectedDates={selectedDates} zoneId={zoneId} zones={zones}
            initialConditions={conditions}
            windows={windows}
            staffSource={staffSource}
            onBack={() => history.back()}
            onConfirmed={(r) => { history.pushState({ step: 3 }, ""); setResult(r); setStep(3); }}
          />
        )}
        {step === 3 && result && <Step3Confirmed result={result} staffSource={staffSource} />}
      </div>
    </div>
  );
}
