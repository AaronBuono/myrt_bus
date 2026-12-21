export const dynamic = "force-dynamic";

import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { hashToken, looksLikeToken } from "@/lib/tokens";
import { rateLimit, clientKey } from "@/lib/rate-limit";
import { getTripByTokenHash, checksOpenAt } from "@/lib/queries/trip";
import { getBookingSettings } from "@/lib/queries/booking";
import { helpAddress } from "@/lib/email";
import { fmtDateTime } from "@/lib/time";
import { TRIP_LINK_EXPIRED } from "@/lib/trip-messages";
import { HELP_TEAM, BUS_PARKING, IS_TEST_SITE } from "@/lib/site";
import TripFlow from "@/components/trip/TripFlow";

// The URL holds a secret token: keep it out of search engines and Referer headers.
export const metadata: Metadata = {
  title: "Pick up or drop off",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

function Shell({ title, sub, help, children }: { title: string; sub?: string; help: string; children: React.ReactNode }) {
  return (
    <div className="site wiz">
      <div className="wiz-body" style={{ maxWidth: 600 }}>
        <div className="wiz-head" style={{ paddingTop: 4, marginBottom: 20 }}>
          <h1>{title}</h1>
          {sub && <p>{sub}</p>}
        </div>
        {children}
        {help && (
          <p style={{ textAlign: "center", color: "var(--d-ink-2)", marginTop: 24, fontSize: 17 }}>
            Something not working? Please contact {HELP_TEAM} at <a href={`mailto:${help}`} className="d-link" style={{ overflowWrap: "anywhere" }}>{help}</a>.
          </p>
        )}
      </div>
    </div>
  );
}

export default async function TripPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ step?: string; done?: string }> }) {
  const [{ token }, { step, done }] = await Promise.all([params, searchParams]);
  const allowed = await rateLimit(`trip-view:${clientKey(await headers())}`, 120, 600);
  const [trip, settings] = await Promise.all([
    allowed && looksLikeToken(token) ? getTripByTokenHash(hashToken(token)) : Promise.resolve(null),
    getBookingSettings().catch(() => null),
  ]);
  const help = helpAddress(settings?.replyTo);

  if (!trip) {
    return (
      <Shell title={allowed ? "This link no longer works" : "Too many attempts"} help={help}>
        <div className="card" style={{ textAlign: "center", display: "flex", flexDirection: "column", gap: 18, alignItems: "center" }}>
          <p>{allowed ? TRIP_LINK_EXPIRED : "Please wait a few minutes and try again."}</p>
          <Link href="/qr" className="btn-primary">Enter my booking reference</Link>
        </div>
      </Shell>
    );
  }

  const sub = `${trip.reference}: ${fmtDateTime(trip.pickupAt)} to ${fmtDateTime(trip.returnAt)}`;
  const { check_in: cin, check_out: cout } = trip.checks;

  if (cout || (trip.status === "returned" && !cin)) {
    return (
      <Shell title={cout ? "Drop-off done ✓" : "All done, thank you"} sub={sub} help={help}>
        <div className="card" style={{ textAlign: "center", display: "flex", flexDirection: "column", gap: 12 }}>
          <p style={{ fontWeight: 700, fontSize: 20 }}>{cout ? "Thank you. Your drop-off is recorded." : "This booking is finished."}</p>
          {cout && (
            <p>
              Odometer {cout.odometer?.toLocaleString("en-AU")} km
              {cin?.odometer != null && cout.odometer != null ? `, ${(cout.odometer - cin.odometer).toLocaleString("en-AU")} km driven` : ""}.
            </p>
          )}
          <p style={{ fontWeight: 700 }}>
            Lock the bus, then drop the key through the key slot at WAW.
          </p>
          <p>There&apos;s nothing more to do. Thanks for using the Alpine Community Bus.</p>
        </div>
      </Shell>
    );
  }

  // After the pick-up: a clear "done" screen (straight after submitting, or when they reopen the
  // link later) with a button to start the drop-off, rather than landing part way down that form.
  if (cin && step !== "out") {
    const justDone = done === "pickup";
    return (
      <Shell title={justDone ? "Pick-up done ✓" : "You've picked up the bus"} sub={sub} help={help}>
        <div className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {justDone && <p style={{ fontWeight: 700, fontSize: 20 }}>Thank you. Your pick-up is recorded. Enjoy your trip.</p>}
          <p>
            Picked up {fmtDateTime(cin.createdAt)}{cin.odometer != null ? ` at ${cin.odometer.toLocaleString("en-AU")} km` : ""}.
          </p>
          <p>
            <strong>Drop off by {fmtDateTime(trip.returnAt)}</strong> at {BUS_PARKING.name}, {BUS_PARKING.address}.
          </p>
          <p>
            When you&apos;re back, open this same link again (we&apos;ve also emailed it to you), or scan the QR code inside the bus.
            Then press the button below.
          </p>
          <Link href={`/trip/${token}?step=out`} className="btn-primary" style={{ width: "100%", textAlign: "center" }}>
            I&apos;m back: ready to drop off
          </Link>
        </div>
      </Shell>
    );
  }

  // Key collected early (often the day before): the bus may still be out with the previous hirer.
  const opensAt = checksOpenAt(trip.pickupAt);
  if (!cin && Date.now() < opensAt.getTime()) {
    return (
      <Shell title="Your key is ready" sub={sub} help={help}>
        <div className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <p style={{ fontWeight: 700, fontSize: 20 }}>Your hire starts {fmtDateTime(trip.pickupAt)}.</p>
          <p>
            Please don&apos;t take the bus before then: someone else may be using it. It&apos;s parked at {BUS_PARKING.name}, {BUS_PARKING.address}.
          </p>
          <p>
            Open this same link when you get to the bus. The pick-up photos open at {fmtDateTime(opensAt)}.
          </p>
        </div>
      </Shell>
    );
  }

  const kind = cin || step === "out" ? "check_out" : "check_in";
  return (
    <Shell title={kind === "check_in" ? "Pick up: before you drive" : "Drop off: after your trip"} sub={sub} help={help}>
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <p>Hi {trip.contactName.split(" ")[0]}. This takes about 3 minutes.</p>
        {cin && (
          <p className="wiz-summary" style={{ display: "block" }}>
            Picked up {fmtDateTime(cin.createdAt)}{cin.odometer != null ? ` at ${cin.odometer.toLocaleString("en-AU")} km` : ""}. Now record the drop-off below.
          </p>
        )}
        {!cin && kind === "check_in" && (
          <p style={{ fontSize: 17 }}>
            Already back from your trip and missed the pick-up photos? <Link href={`/trip/${token}?step=out`} className="d-link">Drop off instead</Link>.
          </p>
        )}
        {!cin && kind === "check_out" && (
          <p style={{ fontSize: 17 }}>
            Haven&apos;t left yet? <Link href={`/trip/${token}`} className="d-link">Pick up instead</Link>.
          </p>
        )}
        <div className="card">
          <TripFlow
            key={kind}
            token={token}
            kind={kind}
            savedSlots={trip.photos[kind]}
            odometerOut={cin?.odometer ?? trip.odometerOut}
            photosOptional={IS_TEST_SITE}
          />
        </div>
      </div>
    </Shell>
  );
}
