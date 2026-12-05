export const dynamic = "force-dynamic";

import type { Metadata } from "next";

import { getPricingSnapshot, getUnavailableDates, getCurrentConditions, getHireWindows } from "@/lib/queries/booking";
import BookingWizard from "@/components/booking/BookingWizard";
import { OPERATOR_NAME } from "@/lib/site";
import { canBook } from "@/lib/auth";

export const metadata: Metadata = { title: "Book the bus" };

export default async function BookPage() {
  if (!(await canBook())) {
    return (
      <div style={{ maxWidth: 640, margin: "0 auto", padding: "64px 20px", textAlign: "center" }}>
        <h1 className="text-brand-blue font-bold" style={{ fontSize: 28 }}>Online booking opens soon</h1>
        <p style={{ fontSize: 18, marginTop: 16 }}>
          We&apos;re still getting the {OPERATOR_NAME}&apos;s booking system ready, so we can&apos;t take bookings online yet.
          Please check back soon.
        </p>
      </div>
    );
  }

  const [{ zones }, unavailableDates, conditions, windows] = await Promise.all([
    getPricingSnapshot(),
    getUnavailableDates(),
    getCurrentConditions(),
    getHireWindows(),
  ]);

  // Booking needs a published version to agree to (the API refuses too).
  if (!conditions) {
    return (
      <div style={{ maxWidth: 640, margin: "0 auto", padding: "64px 20px", textAlign: "center" }}>
        <h1 className="text-brand-blue font-bold" style={{ fontSize: 28 }}>Booking is unavailable</h1>
        <p style={{ fontSize: 18, marginTop: 16 }}>
          The conditions of use couldn&apos;t be loaded. Please contact us before booking.
        </p>
      </div>
    );
  }

  return (
    <div>
      <BookingWizard
        zones={zones}
        unavailableDates={unavailableDates}
        windows={windows}
      conditions={{ id: conditions.id, version: conditions.version, content: conditions.content }}
      />
    </div>
  );
}
