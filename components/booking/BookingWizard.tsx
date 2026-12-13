"use client";

import { useState, useEffect, Fragment } from "react";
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

const STEPS = ["Dates & Destination", "Your Details", "Confirmed"];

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
    <div>
      {/* Hidden on the confirmation step, which has its own h1 */}
      {step < 3 && (staffMode ? (
        <div className="bg-brand-blue px-6 py-6 text-center rounded-xl">
          <h1 className="text-2xl font-bold text-white mb-1">{staffSource === "paper" ? "Copy a paper booking" : "New booking for a hirer"}</h1>
          <p className="text-white/80 text-base">
            {staffSource === "paper"
              ? "Enter the booking exactly as it is on the paper form. Opening-hours limits don't apply."
              : <>Book the bus on someone else&apos;s behalf. Enter the hirer&apos;s details, not your own.</>}
          </p>
        </div>
      ) : (
        <div className="bg-brand-blue px-6 py-8 text-center">
          <h1 className="text-3xl font-bold text-white mb-1">Book the bus</h1>
          <p className="text-white/80 text-base">Choose your dates, fill in your details, and get a booking reference straight away.</p>
        </div>
      ))}

      {/* Step progress */}
      <div style={{ background: "#fff", borderBottom: "1px solid var(--border)", padding: "20px 24px" }}>
        <div style={{ maxWidth: 640, margin: "0 auto", display: "flex", alignItems: "center" }}>
          {STEPS.map((label, i) => {
            const n = i + 1;
            const active = step === n;
            const done = step > n;
            return (
              <Fragment key={n}>
                <div style={{ display: "flex", alignItems: "center", gap: 10, flexShrink: 0 }}>
                  <div style={{
                    width: 34, height: 34, borderRadius: "50%",
                    display: "flex", alignItems: "center", justifyContent: "center",
                    fontSize: 13, fontWeight: 700, flexShrink: 0,
                    background: done ? "#16A34A" : active ? "var(--navy)" : "var(--cream)",
                    color: done || active ? "#fff" : "var(--muted)",
                    border: done || active ? "none" : "2px solid var(--border)",
                    transition: "all 0.2s",
                  }}>
                    {done ? (
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="20 6 9 17 4 12"/>
                      </svg>
                    ) : n}
                  </div>
                  <span className="hidden sm:inline" style={{ fontSize: 14, fontWeight: active ? 700 : 500, color: active ? "var(--navy)" : done ? "var(--muted)" : "var(--muted-light)", whiteSpace: "nowrap" }}>
                    {label}
                  </span>
                </div>
                {i < STEPS.length - 1 && (
                  <div style={{ flex: 1, height: 2, background: done ? "#16A34A" : "var(--border)", margin: "0 12px", minWidth: 20, transition: "background 0.3s" }} />
                )}
              </Fragment>
            );
          })}
        </div>
      </div>

      {/* Step content */}
      <div style={{ maxWidth: step === 1 ? 900 : 680, margin: "0 auto", padding: "32px 20px 64px" }}>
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
