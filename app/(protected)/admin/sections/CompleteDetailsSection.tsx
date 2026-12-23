import Link from "next/link";
import { getPricingSnapshot, getCurrentConditions, getHireWindows } from "@/lib/queries/booking";
import { getPendingBooking } from "@/lib/queries/details";
import CompleteDetails from "@/components/booking/CompleteDetails";

/**
 * Fill in the rest of a booking WAW took with only dates, a name and a mobile (`section=details`).
 * `date` is the Today day it was opened from, to go back to it for the key handover.
 */
export default async function CompleteDetailsSection({ bookingId = "", date, basePath }: {
  bookingId?: string; date?: string; basePath: string;
}) {
  const [p, { zones }, conditions, windows] = await Promise.all([
    getPendingBooking(bookingId), getPricingSnapshot(), getCurrentConditions(), getHireWindows(),
  ]);
  const doneHref = date && /^\d{4}-\d{2}-\d{2}$/.test(date)
    ? `${basePath}?section=day&date=${date}`
    : `${basePath}?section=bookings&bookingId=${encodeURIComponent(bookingId)}`;

  if (!p || !conditions) {
    return (
      <div className="card p-6">
        <p className="text-base font-semibold">
          {p ? "The conditions of use couldn't be loaded, so this can't be filled in yet." : "This booking doesn't need any more details."}
        </p>
        <Link href={doneHref} className="btn-secondary mt-4 inline-block">Back</Link>
      </div>
    );
  }

  // The licence number and addresses stay on the server (WAW can't see them): only whether we have them.
  const { contactAddress, driverAddress, licenceNumber, creatorEmail: _creator, ...safe } = p;
  return (
    <CompleteDetails
      booking={{ ...safe, onFile: { contactAddress: !!contactAddress, driverAddress: !!driverAddress, licenceNumber: !!licenceNumber } }}
      zones={zones}
      windows={windows}
      conditions={{ id: conditions.id, version: conditions.version, content: conditions.content }}
      doneHref={doneHref}
    />
  );
}
