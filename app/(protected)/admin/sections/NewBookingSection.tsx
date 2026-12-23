import Link from "next/link";
import { getPricingSnapshot, getUnavailableDates, getCurrentConditions, getHireWindows } from "@/lib/queries/booking";
import { getKeySupply } from "@/lib/queries/keys";
import BookingWizard from "@/components/booking/BookingWizard";
import type { StaffSource } from "@/lib/validation/booking";

/** Paper bookings were agreed before the portal: any day, any time (the bus still can't be double-booked). */
const ANY_TIME = { hours: [], returnFrom: "00:00", returnTo: "23:45" };

const ADMIN_KINDS = [
  { key: "paper", label: "Paper booking", hint: "Copying a booking from the paper book" },
  { key: "admin", label: "Taking a booking now", hint: "Phone or in person, recorded under your name" },
] as const;

/**
 * The public booking form, used by staff on a hirer's behalf.
 * WAW staff (/coordinator) always book as "waw"; an admin (/admin) picks "paper" or "admin".
 */
export default async function NewBookingSection({ source, basePath }: { source: StaffSource; basePath?: string }) {
  const [{ zones }, unavailableDates, conditions, windows, keySupply] = await Promise.all([
    getPricingSnapshot(),
    getUnavailableDates(),
    getCurrentConditions(),
    getHireWindows(),
    getKeySupply(),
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
    <div className="flex flex-col gap-4">
      {source !== "waw" && basePath && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" role="group" aria-label="Kind of booking">
          {ADMIN_KINDS.map((k) => {
            const active = k.key === source;
            return (
              <Link
                key={k.key}
                href={`${basePath}?section=book&kind=${k.key}`}
                aria-current={active ? "true" : undefined}
                className={[
                  "rounded-xl border-2 px-5 py-4 transition-colors",
                  active ? "border-brand-blue bg-[#EEF2FF]" : "border-[#DDE1EA] bg-white hover:border-brand-blue/40",
                ].join(" ")}
              >
                <span className="block text-lg font-bold text-brand-blue">{k.label}</span>
                <span className="block text-base text-[#5E6470]">{k.hint}</span>
              </Link>
            );
          })}
        </div>
      )}
      <BookingWizard
        key={source}
        staffSource={source}
        zones={zones}
        unavailableDates={unavailableDates}
        keySupply={keySupply}
        windows={source === "paper" ? ANY_TIME : windows}
        conditions={{ id: conditions.id, version: conditions.version, content: conditions.content }}
      />
    </div>
  );
}
