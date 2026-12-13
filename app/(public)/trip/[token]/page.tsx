export const dynamic = "force-dynamic";

import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { hashToken, looksLikeToken } from "@/lib/tokens";
import { rateLimit, clientKey } from "@/lib/rate-limit";
import { getTripByTokenHash } from "@/lib/queries/trip";
import { getBookingSettings } from "@/lib/queries/booking";
import { helpAddress } from "@/lib/email";
import { fmtDateTime } from "@/lib/time";
import { TRIP_LINK_EXPIRED } from "@/lib/trip-messages";
import { HELP_TEAM, RETURN_INSTRUCTION } from "@/lib/site";
import TripFlow from "@/components/trip/TripFlow";
import { PageHead, Notice, CheckCircleIcon } from "@/components/pub/Icons";

// The URL holds a secret token: keep it out of search engines and Referer headers.
export const metadata: Metadata = {
  title: "Check in or out",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

function Shell({ title, sub, help, children }: { title: string; sub?: string; help: string; children: React.ReactNode }) {
  return (
    <div>
      <PageHead title={title} sub={sub} />
      <div className="pub-narrow" style={{ paddingTop: 24, paddingBottom: 72, maxWidth: 600 }}>
        {children}
        {help && (
          <p className="pub-muted" style={{ marginTop: 32 }}>
            Something not working? Please contact {HELP_TEAM} at <a href={`mailto:${help}`} className="pub-link" style={{ overflowWrap: "anywhere" }}>{help}</a>.
          </p>
        )}
      </div>
    </div>
  );
}

export default async function TripPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ step?: string }> }) {
  const [{ token }, { step }] = await Promise.all([params, searchParams]);
  const allowed = await rateLimit(`trip-view:${clientKey(await headers())}`, 120, 600);
  const [trip, settings] = await Promise.all([
    allowed && looksLikeToken(token) ? getTripByTokenHash(hashToken(token)) : Promise.resolve(null),
    getBookingSettings().catch(() => null),
  ]);
  const help = helpAddress(settings?.replyTo);

  if (!trip) {
    return (
      <Shell title={allowed ? "This link no longer works" : "Too many attempts"} help={help}>
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <Notice tone="amber"><p>{allowed ? TRIP_LINK_EXPIRED : "Please wait a few minutes and try again."}</p></Notice>
          <div><Link href="/qr" className="pub-btn">Enter my booking reference</Link></div>
        </div>
      </Shell>
    );
  }

  const sub = `${trip.reference}: ${fmtDateTime(trip.pickupAt)} to ${fmtDateTime(trip.returnAt)}`;
  const { check_in: cin, check_out: cout } = trip.checks;

  if (cout || (trip.status === "returned" && !cin)) {
    return (
      <Shell title="All done, thank you" sub={sub} help={help}>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <p style={{ display: "flex", alignItems: "center", gap: 10, color: "var(--green)", fontWeight: 700, fontSize: 20 }}><CheckCircleIcon size={30} />{cout ? "You've checked out." : "This booking is finished."}</p>
          {cout && (
            <p>
              Odometer {cout.odometer?.toLocaleString("en-AU")} km
              {cin?.odometer != null && cout.odometer != null ? `, ${(cout.odometer - cin.odometer).toLocaleString("en-AU")} km driven` : ""}.
            </p>
          )}
          <p>
            Lock the bus. {RETURN_INSTRUCTION} Thanks for using the Alpine Community Bus.
          </p>
        </div>
      </Shell>
    );
  }

  const kind = cin || step === "out" ? "check_out" : "check_in";
  return (
    <Shell title={kind === "check_in" ? "Check in before you drive" : "Check out after your trip"} sub={sub} help={help}>
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <p>Hi {trip.contactName.split(" ")[0]}. This takes about 3 minutes.</p>
        {cin && (
          <Notice tone="green"><p>Checked in {fmtDateTime(cin.createdAt)}{cin.odometer != null ? ` at ${cin.odometer.toLocaleString("en-AU")} km` : ""}. Use this page again when you bring the bus back.</p></Notice>
        )}
        {!cin && kind === "check_in" && (
          <p className="pub-muted">
            Already back from your trip and forgot to check in? <Link href={`/trip/${token}?step=out`} className="pub-link">Check out instead</Link>.
          </p>
        )}
        {!cin && kind === "check_out" && (
          <p className="pub-muted">
            Haven&apos;t left yet? <Link href={`/trip/${token}`} className="pub-link">Check in instead</Link>.
          </p>
        )}
        <div style={{ marginTop: 8 }}>
          <TripFlow
            key={kind}
            token={token}
            kind={kind}
            savedSlots={trip.photos[kind]}
            odometerOut={cin?.odometer ?? trip.odometerOut}
          />
        </div>
      </div>
    </Shell>
  );
}
