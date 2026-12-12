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

// The URL holds a secret token: keep it out of search engines and Referer headers.
export const metadata: Metadata = {
  title: "Check in or out",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

function Shell({ title, sub, help, children }: { title: string; sub?: string; help: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="bg-brand-blue px-6 py-8 text-center">
        <h1 className="text-3xl font-bold text-white mb-1">{title}</h1>
        {sub && <p className="text-white/80 text-base">{sub}</p>}
      </div>
      <div style={{ maxWidth: 560, margin: "0 auto", padding: "24px 16px 64px" }}>
        {children}
        {help && (
          <p className="text-center text-[15px] text-[#5E6470] mt-6">
            Something not working? Please contact {HELP_TEAM} at <a href={`mailto:${help}`} className="font-bold text-brand-blue underline">{help}</a>.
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
        <div className="card text-center space-y-4">
          <p className="text-[16px] leading-relaxed">{allowed ? TRIP_LINK_EXPIRED : "Please wait a few minutes and try again."}</p>
          <Link href="/qr" className="btn-primary btn-lg inline-block">Enter my booking reference</Link>
        </div>
      </Shell>
    );
  }

  const sub = `${trip.reference} · ${fmtDateTime(trip.pickupAt)} to ${fmtDateTime(trip.returnAt)}`;
  const { check_in: cin, check_out: cout } = trip.checks;

  if (cout || (trip.status === "returned" && !cin)) {
    return (
      <Shell title="All done, thank you" sub={sub} help={help}>
        <div className="card text-center space-y-3">
          <p style={{ fontSize: 40 }} aria-hidden>✓</p>
          <p className="text-[18px] font-bold">{cout ? "You've checked out." : "This booking is finished."}</p>
          {cout && (
            <p className="text-[16px]">
              Odometer {cout.odometer?.toLocaleString("en-AU")} km
              {cin?.odometer != null && cout.odometer != null ? `, ${(cout.odometer - cin.odometer).toLocaleString("en-AU")} km driven` : ""}.
            </p>
          )}
          <p className="text-[16px] leading-relaxed">
            Lock the bus. {RETURN_INSTRUCTION} Thanks for using the Alpine Community Bus.
          </p>
        </div>
      </Shell>
    );
  }

  const kind = cin || step === "out" ? "check_out" : "check_in";
  return (
    <Shell title={kind === "check_in" ? "Check in before you drive" : "Check out after your trip"} sub={sub} help={help}>
      <div className="space-y-4">
        <p className="text-[16px]">Hi {trip.contactName.split(" ")[0]}. This takes about 3 minutes.</p>
        {cin && (
          <p className="text-[15px] p-3 rounded-lg bg-[#F1F8F4] text-[#1B4332]">
            ✓ Checked in {fmtDateTime(cin.createdAt)}{cin.odometer != null ? ` at ${cin.odometer.toLocaleString("en-AU")} km` : ""}. Use this page again when you bring the bus back.
          </p>
        )}
        {!cin && kind === "check_in" && (
          <p className="text-[15px]">
            Already back from your trip and forgot to check in? <Link href={`/trip/${token}?step=out`} className="font-bold text-brand-blue underline">Check out instead</Link>.
          </p>
        )}
        {!cin && kind === "check_out" && (
          <p className="text-[15px]">
            Haven&apos;t left yet? <Link href={`/trip/${token}`} className="font-bold text-brand-blue underline">Check in instead</Link>.
          </p>
        )}
        <div className="card">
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
