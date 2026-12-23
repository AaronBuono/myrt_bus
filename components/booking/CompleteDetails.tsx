"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { PricingZone } from "@/lib/queries/home";
import type { HireWindows } from "@/lib/hours";
import type { ConditionsInfo } from "./BookingWizard";
import type { PendingBooking } from "@/lib/queries/details";
import Step2Details from "./Step2Details";
import ZonePicker from "./ZonePicker";

/** A pending booking as the browser may see it: private fields are only "on file" or not. */
export type PendingDetails = Omit<PendingBooking, "contactAddress" | "driverAddress" | "licenceNumber" | "creatorEmail"> & {
  onFile: { contactAddress: boolean; driverAddress: boolean; licenceNumber: boolean };
};

/** The rest of a booking taken with only dates, a name and a mobile, filled in before the key goes out. */
export default function CompleteDetails({ booking, zones, windows, conditions, doneHref }: {
  booking: PendingDetails; zones: PricingZone[]; windows: HireWindows; conditions: ConditionsInfo; doneHref: string;
}) {
  const router = useRouter();
  // A zone that has since been retired isn't in the list, so it has to be chosen again.
  const [zoneId, setZoneId] = useState(zones.some((z) => z.id === booking.zoneId) ? booking.zoneId : "");

  return (
    <div className="site wiz">
      <div className="wiz-body" style={{ paddingBottom: 0 }}>
        <div className="wiz-staff-head">
          <h1>Fill in the rest</h1>
          <p>Booking {booking.reference} for {booking.contactName}. Everything here is needed before the key is handed over.</p>
        </div>
      </div>
      <div className="wiz-body" style={{ display: "flex", flexDirection: "column", gap: 28 }}>
        <section aria-labelledby="zone-title" id="field-zoneId">
          <h2 id="zone-title" className="wiz-h2">Where are they going?</h2>
          <p className="wiz-sub">The price is per day and depends on how far they go.</p>
          <ZonePicker zones={zones} value={zoneId} onChange={setZoneId} labelledBy="zone-title" />
        </section>
        <Step2Details
          selectedDates={[booking.startDate, booking.endDate]} zoneId={zoneId} zones={zones}
          initialConditions={conditions} windows={windows} staffSource="waw" complete={booking}
          onBack={() => router.push(doneHref)}
          onConfirmed={() => { router.push(doneHref); router.refresh(); }}
        />
      </div>
    </div>
  );
}
