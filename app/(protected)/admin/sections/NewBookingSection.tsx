import { getPricingSnapshot, getUnavailableDates, getCurrentConditions, getHireWindows } from "@/lib/queries/booking";
import BookingWizard from "@/components/booking/BookingWizard";

/** WAW staff: the public booking form, booking on a hirer's behalf. */
export default async function NewBookingSection() {
  const [{ zones }, unavailableDates, conditions, windows] = await Promise.all([
    getPricingSnapshot(),
    getUnavailableDates(),
    getCurrentConditions(),
    getHireWindows(),
  ]);

  if (!conditions) {
    return (
      <div className="card p-6">
        <p className="text-base font-semibold">The conditions of use couldn&apos;t be loaded, so bookings can&apos;t be made.</p>
        <p className="text-sm text-[#5E6470] mt-2">An administrator needs to publish them in Admin → Conditions.</p>
      </div>
    );
  }

  return (
    <BookingWizard
      staffMode
      zones={zones}
      unavailableDates={unavailableDates}
      windows={windows}
      conditions={{ id: conditions.id, version: conditions.version, content: conditions.content }}
    />
  );
}
