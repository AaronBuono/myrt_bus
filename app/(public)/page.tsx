export const dynamic = "force-dynamic";

import Image from "next/image";
import Link from "next/link";
import { getHomePageData } from "@/lib/queries/home";
import { hoursLines } from "@/lib/hours";
import { HELP_TEAM, BUS_PARKING, BUS_PARKING_PHOTO, RETURN_INSTRUCTION } from "@/lib/site";
import { Notice, TickIcon, KeyIcon, BusIcon } from "@/components/pub/Icons";

const STEPS = [
  {
    title: "Book online",
    body: "Pick your dates, tell us where you're going, and you'll get a booking reference by email straight away.",
  },
  {
    title: "Get the key at WAW",
    body: "WAW Credit Union staff hand over the key at WAW in Myrtleford. Bring the driver's licence, and pay there if your booking has a cost.",
  },
  {
    title: "Collect the bus",
    body: `The bus is parked at ${BUS_PARKING.name}, ${BUS_PARKING.address}. Look for the Alpine Community Bus sign.`,
  },
  {
    title: "Return it",
    body: `Bring the bus back clean with a full tank. ${RETURN_INSTRUCTION}`,
  },
];

const CONDITIONS_SUMMARY = [
  "For community use only, not for profit.",
  "The driver must be 21 or over with a full Australian or New Zealand car licence.",
  "Up to 12 people including the driver. Seatbelts on at all times.",
  "No smoking or alcohol on board.",
  "Return the bus clean and with a full tank, or fees apply.",
  "Report any damage or incident straight away.",
];

export default async function HomePage() {
  const { zones, bank, hours, contactEmail } = await getHomePageData();
  const hourLines = hours.length ? hoursLines(hours) : [];

  return (
    <>
      {/* Top: what it is and the one action */}
      <section aria-labelledby="hero-title">
        <div className="pub-wrap home-hero-grid">
          <div>
            <h1 id="hero-title" className="pub-h1" style={{ marginBottom: 16 }}>
              Book the Alpine Community Bus
            </h1>
            <p className="pub-lead" style={{ marginBottom: 28 }}>
              A 12-seat bus for community groups and residents across the Alpine Shire, run by volunteers from the Myrtleford Lions Club.
            </p>
            <Link href="/book" className="pub-btn">Book the bus</Link>
            <p className="pub-muted pub-small" style={{ marginTop: 14 }}>
              Already booked? Use the link in your confirmation email to change or cancel.
            </p>
          </div>
          <div className="home-photo">
            {BUS_PARKING_PHOTO ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img className="home-photo-img" src={BUS_PARKING_PHOTO} alt={`The Alpine Community Bus parked at ${BUS_PARKING.name}`} />
            ) : (
              <>
                <Image src="/logo-lions.png" alt="" width={96} height={96} className="rounded-full" />
                <p style={{ fontSize: 18, color: "#fff", maxWidth: 260 }}>Photo of the newly wrapped bus coming soon</p>
              </>
            )}
          </div>
        </div>
      </section>

      {/* How it works */}
      <section aria-labelledby="how-title" className="pub-section" style={{ background: "var(--band)" }}>
        <div className="pub-wrap">
          <h2 id="how-title" className="pub-h2" style={{ marginBottom: 32 }}>How it works</h2>
          <ol className="home-steps">
            {STEPS.map(({ title, body }, i) => (
              <li key={title}>
                <span className="home-step-num" aria-hidden>{i + 1}</span>
                <div>
                  <h3 className="pub-h3" style={{ marginBottom: 4 }}>{title}</h3>
                  <p className="pub-muted">{body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Prices and conditions */}
      <section className="pub-section">
        <div className="pub-wrap home-two">
          <div aria-labelledby="pricing-title">
            <h2 id="pricing-title" className="pub-h2" style={{ marginBottom: 8 }}>Daily prices</h2>
            <p className="pub-muted" style={{ marginBottom: 20 }}>Priced by how far you&apos;re going, per day.</p>
            <ul className="home-prices">
              {zones.map((z) => (
                <li key={z.id}>
                  <div>
                    <p style={{ fontWeight: 700 }}>{z.zoneName}</p>
                    {z.examples && <p className="pub-muted pub-small">{z.examples}</p>}
                  </div>
                  <p className="pub-num" style={{ fontWeight: 700, whiteSpace: "nowrap" }}>${z.ratePerDay}</p>
                </li>
              ))}
            </ul>
            <div style={{ marginTop: 20 }}>
              <Notice tone="amber">
                <p>Pay when you pick up the key. Some community organisations aren&apos;t charged; we&apos;ll let you know when you book.</p>
              </Notice>
            </div>
          </div>

          <div aria-labelledby="conditions-title" style={{ marginTop: 0 }}>
            <h2 id="conditions-title" className="pub-h2" style={{ marginBottom: 8 }}>Before you book</h2>
            <p className="pub-muted" style={{ marginBottom: 20 }}>The main conditions of use:</p>
            <ul className="home-ticks">
              {CONDITIONS_SUMMARY.map((c) => (
                <li key={c}><TickIcon /><span>{c}</span></li>
              ))}
            </ul>
            <p style={{ marginTop: 20 }}>
              <Link href="/conditions" className="pub-link">Read the full conditions of use</Link>
            </p>
          </div>
        </div>
      </section>

      {/* Where to go, and help */}
      <section aria-labelledby="where-title" className="pub-section">
        <div className="pub-wrap">
          <h2 id="where-title" className="pub-h2" style={{ marginBottom: 32 }}>Where to go</h2>
          <div className="home-places">
            {bank && (
              <div>
                <h3 className="pub-h3" style={{ display: "flex", gap: 10, alignItems: "center", marginBottom: 8 }}>
                  <KeyIcon /> Get the key
                </h3>
                <p style={{ fontWeight: 700 }}>{bank.bankName}</p>
                <p>{bank.streetAddress}</p>
                {hourLines.length > 0 && (
                  <ul className="pub-muted" style={{ marginTop: 8, listStyle: "none", padding: 0 }}>
                    {hourLines.map((l) => <li key={l}>{l}</li>)}
                  </ul>
                )}
              </div>
            )}
            <div>
              <h3 className="pub-h3" style={{ display: "flex", gap: 10, alignItems: "center", marginBottom: 8 }}>
                <BusIcon /> Get the bus
              </h3>
              <p style={{ fontWeight: 700 }}>{BUS_PARKING.name}</p>
              <p>{BUS_PARKING.address}</p>
              <p className="pub-muted" style={{ marginTop: 8 }}>{RETURN_INSTRUCTION}</p>
            </div>
          </div>
          <div style={{ marginTop: 40 }}>
            <Notice tone="blue">
              <p style={{ fontWeight: 700 }}>Questions about booking?</p>
              <p>
                Please contact {HELP_TEAM} at{" "}
                <a href={`mailto:${contactEmail}`} className="pub-link" style={{ overflowWrap: "anywhere" }}>{contactEmail}</a>
              </p>
            </Notice>
          </div>
        </div>
      </section>
    </>
  );
}
