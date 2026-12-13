export const dynamic = "force-dynamic";

import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { getManageableBooking, getUnavailableDates, getBookingSettings, getHireWindows } from "@/lib/queries/booking";
import { hashToken, looksLikeToken } from "@/lib/tokens";
import { rateLimit, clientKey } from "@/lib/rate-limit";
import ManageBooking from "@/components/manage/ManageBooking";
import { Notice } from "@/components/pub/Icons";

// The URL contains a secret token: keep it out of search engines and Referer headers.
export const metadata: Metadata = {
  title: "Manage your booking",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

function LinkProblem({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <h1 className="pub-h1" style={{ fontSize: "clamp(30px, 5vw, 40px)" }}>{title}</h1>
      <Notice tone="amber">{children}</Notice>
      <div><Link href="/" className="pub-btn pub-btn-outline">Back to home</Link></div>
    </div>
  );
}

export default async function ManagePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;

  const allowed = await rateLimit(`manage-view:${clientKey(await headers())}`, 60, 600);
  const booking = allowed && looksLikeToken(token) ? await getManageableBooking(hashToken(token)) : null;

  if (!booking) {
    return (
      <div className="pub-narrow" style={{ paddingTop: 40, paddingBottom: 72 }}>
        <LinkProblem title={allowed ? "This link no longer works" : "Too many attempts"}>
          {allowed ? (
            <p>
              The booking may have been changed, cancelled or already picked up. If you changed your dates,
              use the link in your most recent confirmation email.
            </p>
          ) : (
            <p>Please wait a few minutes and try again.</p>
          )}
        </LinkProblem>
      </div>
    );
  }

  const [unavailableDates, settings, windows] = await Promise.all([
    getUnavailableDates(booking.id),
    getBookingSettings(),
    getHireWindows(),
  ]);

  const hoursToPickup = (new Date(booking.pickupAt).getTime() - Date.now()) / 3_600_000;
  let lockedReason: string | null = null;
  if (hoursToPickup <= 0) {
    lockedReason = "The pick-up time for this booking has passed, so it can't be changed online.";
  } else if (settings.selfCancelCutoffHours > 0 && hoursToPickup < settings.selfCancelCutoffHours) {
    lockedReason = `Bookings can't be changed or cancelled online within ${settings.selfCancelCutoffHours} hours of pick-up.`;
  }

  return (
    <div>
      <div style={{ borderBottom: "1px solid var(--line)", background: "var(--band)" }}>
        <div className="pub-narrow" style={{ paddingTop: 32, paddingBottom: 24 }}>
          <h1 className="pub-h1" style={{ fontSize: "clamp(30px, 5vw, 40px)" }}>Your booking</h1>
          <p className="pub-muted" style={{ marginTop: 6 }}>Change your dates or cancel. Please keep this link private.</p>
        </div>
      </div>
      <div style={{ maxWidth: 900, margin: "0 auto", padding: "32px 20px 72px" }}>
        <ManageBooking
          token={token}
          booking={booking}
          unavailableDates={unavailableDates}
          windows={windows}
          lockedReason={lockedReason}
          contactEmail={settings.replyTo}
        />
      </div>
    </div>
  );
}
