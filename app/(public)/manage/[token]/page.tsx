export const dynamic = "force-dynamic";

import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { getManageableBooking, getUnavailableDates, getBookingSettings, getHireWindows } from "@/lib/queries/booking";
import { getKeySupply } from "@/lib/queries/keys";
import { hashToken, looksLikeToken } from "@/lib/tokens";
import { rateLimit, clientKey } from "@/lib/rate-limit";
import ManageBooking from "@/components/manage/ManageBooking";

// The URL contains a secret token: keep it out of search engines and Referer headers.
export const metadata: Metadata = {
  title: "Manage your booking",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="card" style={{ textAlign: "center", padding: "40px 24px" }}>
      <h1 style={{ fontSize: 32, lineHeight: 1.15, marginBottom: 12 }}>{title}</h1>
      <div style={{ color: "var(--d-ink-2)", maxWidth: 480, margin: "0 auto" }}>{children}</div>
      <Link href="/" className="btn-secondary" style={{ marginTop: 24 }}>Back to the home page</Link>
    </div>
  );
}

export default async function ManagePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;

  const allowed = await rateLimit(`manage-view:${clientKey(await headers())}`, 60, 600);
  const booking = allowed && looksLikeToken(token) ? await getManageableBooking(hashToken(token)) : null;

  if (!booking) {
    return (
      <div className="site wiz"><div className="wiz-body">
        <Notice title={allowed ? "This link no longer works" : "Too many attempts"}>
          {allowed ? (
            <p>
              The booking may have been changed, cancelled or already picked up. If you changed your dates,
              use the link in your most recent confirmation email.
            </p>
          ) : (
            <p>Please wait a few minutes and try again.</p>
          )}
        </Notice>
      </div></div>
    );
  }

  const [unavailableDates, settings, windows, keySupply] = await Promise.all([
    getUnavailableDates(booking.id),
    getBookingSettings(),
    getHireWindows(),
    getKeySupply(booking.id),
  ]);

  const hoursToPickup = (new Date(booking.pickupAt).getTime() - Date.now()) / 3_600_000;
  let lockedReason: string | null = null;
  if (hoursToPickup <= 0) {
    lockedReason = "The pick-up time for this booking has passed, so it can't be changed online.";
  } else if (settings.selfCancelCutoffHours > 0 && hoursToPickup < settings.selfCancelCutoffHours) {
    lockedReason = `Bookings can't be changed or cancelled online within ${settings.selfCancelCutoffHours} hours of pick-up.`;
  }

  return (
    <div className="site wiz">
      <div className="wiz-body" style={{ paddingBottom: 0 }}>
        <div className="wiz-head" style={{ paddingTop: 4 }}>
          <h1>Your booking</h1>
          <p>Change your dates or cancel. Please keep this link private.</p>
        </div>
      </div>
      <div className="wiz-body">
        <ManageBooking
          token={token}
          booking={booking}
          unavailableDates={unavailableDates}
          windows={windows}
          keySupply={keySupply}
          lockedReason={lockedReason}
        />
      </div>
    </div>
  );
}
