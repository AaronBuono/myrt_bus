export const dynamic = "force-dynamic";

import type { Metadata } from "next";

import { getPricingSnapshot, getUnavailableDates, getCurrentConditions, getHireWindows } from "@/lib/queries/booking";
import BookingWizard from "@/components/booking/BookingWizard";
import { BOOKINGS_OPEN, OPERATOR_NAME } from "@/lib/site";
import { canBook } from "@/lib/auth";

export const metadata: Metadata = { title: "Book the bus" };

export default async function BookPage() {
  if (!(await canBook())) {
    return (
      <div className="pub-narrow" style={{ paddingTop: 48, paddingBottom: 72 }}>
        <h1 className="pub-h1" style={{ fontSize: "clamp(30px, 5vw, 40px)" }}>Online booking opens soon</h1>
        <p style={{ marginTop: 16 }}>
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
      <div className="pub-narrow" style={{ paddingTop: 48, paddingBottom: 72 }}>
        <h1 className="pub-h1" style={{ fontSize: "clamp(30px, 5vw, 40px)" }}>Booking is unavailable</h1>
        <p style={{ marginTop: 16 }}>
          The conditions of use couldn&apos;t be loaded. Please contact us before booking.
        </p>
      </div>
    );
  }

  return (
    <div>
      {!BOOKINGS_OPEN && (
        <div role="note" className="pub-banner" style={{ background: "var(--navy)", color: "#fff" }}>
          Booking is closed to the public. You can book here only because you&apos;re signed in as an admin.
          Bookings made here are real: cancel test bookings afterwards.
        </div>
      )}
      <BookingWizard
        zones={zones}
        unavailableDates={unavailableDates}
        windows={windows}
      conditions={{ id: conditions.id, version: conditions.version, content: conditions.content }}
      />
    </div>
  );
}
