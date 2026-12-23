"use client";

import { useState, useEffect } from "react";
import Step1Dates from "./Step1Dates";
import Step2Details from "./Step2Details";
import Step3Confirmed from "./Step3Confirmed";
import type { PricingZone } from "@/lib/queries/home";
import type { HireWindows } from "@/lib/hours";
import type { KeySupply } from "@/lib/key-supply";
import type { StaffSource } from "@/lib/validation/booking";
import type { Category } from "@/lib/category";

export interface BookingResult {
  reference: string;
  amountDue: number;
  category: Category;
  customerCode: string | null;
  isInvoicedOrg: boolean;
  startDate: string;
  endDate: string;
  pickupTime: string;
  returnTime: string;
  /** "YYYY-MM-DDTHH:MM" when WAW is closed at the pick-up time and a key pick-up was chosen. */
  keyPickup?: string | null;
  destination: string;
  zoneName: string;
  contactEmail: string;
  /** WAW booking with details still to fill in before the key is handed over. */
  detailsPending?: boolean;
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
  /** Bus keys and when they're out, to refuse (or warn staff about) a hire with no key. */
  keySupply: KeySupply;
  /** Staff booking on a hirer's behalf: WAW counter (/coordinator), or an admin entering a paper booking or taking one (/admin). */
  staffSource?: StaffSource;
}

const STEPS = ["Dates and destination", "Your details", "Booked"];

export default function BookingWizard({ zones, unavailableDates, conditions, windows, keySupply, staffSource }: Props) {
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
    <div className="site wiz">
      {/* Hidden on the confirmation step, which has its own h1 */}
      {step < 3 && (
        <div className="wiz-body" style={{ paddingBottom: 0 }}>
          {staffMode ? (
            <div className="wiz-staff-head">
              <h1>{staffSource === "paper" ? "Copy a paper booking" : "New booking for a hirer"}</h1>
              <p>
                {staffSource === "paper"
                  ? "Enter the booking as it is on the paper form. Opening-hours limits don't apply, and anything the form doesn't have (email, phone, address, licence) can be left blank."
                  : <>Book the bus on someone else&apos;s behalf. Enter the hirer&apos;s details, not your own.{staffSource === "waw" && " You only need the dates, their name and their mobile to hold the bus."}</>}
              </p>
            </div>
          ) : (
            <div className="wiz-head" style={{ paddingTop: 4 }}>
              <h1>Book the bus</h1>
              <p>Three short steps. You get a booking reference straight away.</p>
            </div>
          )}
          <div className="wiz-progress">
            <p><b>Step {step} of 3:</b> {STEPS[step - 1]}</p>
            <div className="wiz-bars" aria-hidden="true">
              {STEPS.map((_, i) => <span key={i} className={i < step ? "on" : ""} />)}
            </div>
          </div>
        </div>
      )}

      {/* Step content */}
      <div className="wiz-body">
        {step === 1 && (
          <Step1Dates
            zones={zones} unavailableDates={unavailableDates} closedWeekdays={[]}
            selectedDates={selectedDates} setSelectedDates={setSelectedDates}
            zoneId={zoneId} setZoneId={setZoneId}
            keySupply={staffMode ? undefined : keySupply}
            zoneOptional={staffSource === "waw"}
            onNext={() => { history.pushState({ step: 2 }, ""); setStep(2); }}
          />
        )}
        {step === 2 && (
          <Step2Details
            selectedDates={selectedDates} zoneId={zoneId} zones={zones}
            initialConditions={conditions}
            windows={windows}
            keySupply={keySupply}
            staffSource={staffSource}
            onBack={() => history.back()}
            onConfirmed={(r) => { if (!r) return; history.pushState({ step: 3 }, ""); setResult(r); setStep(3); }}
          />
        )}
        {step === 3 && result && <Step3Confirmed result={result} staffSource={staffSource} windows={windows} />}
      </div>
    </div>
  );
}
