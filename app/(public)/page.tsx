export const dynamic = "force-dynamic";

import Link from "next/link";
import HeroPhotos from "@/components/HeroPhotos";
import PlacePhoto from "@/components/PlacePhoto";
import { getHomePageData } from "@/lib/queries/home";
import { hoursLines } from "@/lib/hours";
import { HELP_TEAM, CONTACT_PATH, BUS_PARKING, RETURN_INSTRUCTION } from "@/lib/site";

const STEPS = [
  {
    title: "Book online",
    body: "Pick your dates and where you're going. Your booking reference comes by email straight away.",
  },
  {
    title: "Get the key at WAW",
    body: "WAW Credit Union staff hand over the key. Bring the driver's licence, and pay there if your trip has a cost. Leaving before WAW opens? Get the key the day before.",
  },
  {
    title: "Collect the bus",
    body: `The bus is parked at ${BUS_PARKING.name}. Look for the Alpine Community Bus sign.`,
  },
  {
    title: "Bring it back",
    body: `Drop it off clean with a full tank. ${RETURN_INSTRUCTION}`,
  },
];

const CONDITIONS_SUMMARY = [
  "For community use only, not for profit.",
  "The driver must be 21 or over with a full Australian or New Zealand car licence.",
  "Up to 12 people including the driver. Seatbelts on at all times.",
  "No smoking or alcohol on board.",
  "Drop the bus off clean and with a full tank, or fees apply.",
  "Report any damage or incident straight away.",
];

function Tick() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
      <path d="M4 10.5l4 4 8-9" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Keeps "Myrtleford VIC 3737" together, so a narrow box never leaves the postcode on its own line. */
function Address({ text }: { text: string }) {
  const i = text.indexOf(", ");
  if (i < 0) return text;
  return <>{text.slice(0, i + 1)} <span className="home-town">{text.slice(i + 2)}</span></>;
}

export default async function HomePage() {
  const { zones, bank, hours } = await getHomePageData();
  const lines = hours.length ? hoursLines(hours) : [];

  return (
    <div className="home">
      {/* Hero: the heading card overlaps the photo's left edge on computers, clear of the bus; photo above the text on phones */}
      <section className="home-hero" aria-labelledby="hero-title">
        <div className="d-wrap">
          <div className="home-hero-in">
            <div className="home-hero-card">
              <h1 id="hero-title">Hire the community bus</h1>
              <p className="home-lede">
                A 12-seat bus for clubs, groups and families in the Alpine Shire. Book online today.
              </p>
              <Link href="/book" className="d-btn">Check dates and book</Link>
            </div>
            <HeroPhotos />
          </div>
        </div>
      </section>

      {/* How it works */}
      <section className="home-section" aria-labelledby="how-title">
        <div className="d-wrap">
          <div className="home-band">
            <h2 id="how-title">How it works</h2>
            <ol className="home-steps">
              {STEPS.map((s, i) => (
                <li key={s.title}>
                  <span className="home-step-n" aria-hidden="true">{i + 1}</span>
                  <h3>{s.title}</h3>
                  <p>{s.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>

      {/* Prices and conditions */}
      <section className="home-section" id="prices" aria-labelledby="prices-title">
        <div className="d-wrap home-two">
          <div className="home-card">
            <h2 id="prices-title">Prices</h2>
            <p className="home-muted" style={{ marginBottom: 20 }}>
              Per day, by how far you&apos;re going. Groups with a customer code can enter it when they book.
            </p>
            <ul className="home-prices">
              {zones.map((z) => (
                <li key={z.id}>
                  <span>
                    <span className="zone-name">{z.zoneName}</span>
                    {z.examples && <span className="zone-eg">{z.examples}</span>}
                  </span>
                  <span className="zone-price">${z.rateB} <small>a day</small></span>
                </li>
              ))}
            </ul>
          </div>

          <div className="home-card" aria-labelledby="conditions-title" role="region">
            <h2 id="conditions-title">Before you book</h2>
            <p className="home-muted" style={{ marginBottom: 20 }}>The main conditions of use:</p>
            <ul className="home-checks">
              {CONDITIONS_SUMMARY.map((c) => <li key={c}><Tick /><span>{c}</span></li>)}
            </ul>
            <Link href="/conditions" className="d-link">Read the full conditions of use</Link>
          </div>
        </div>
      </section>

      {/* Where to go */}
      <section className="home-section" id="where" aria-labelledby="where-title">
        <div className="d-wrap">
          <h2 id="where-title">Where to go</h2>
          <p className="home-muted">Everything happens in Myrtleford.</p>
          <div className="home-three">
            {bank && (
              <div className="home-card">
                <PlacePhoto place="bank" />
                <h3>Get the key</h3>
                <p>{bank.bankName}<br /><Address text={bank.streetAddress} /></p>
                {lines.length > 0 && (
                  <>
                    <p className="home-muted" style={{ marginTop: 12, fontSize: 16 }}>Open</p>
                    <ul className="home-hours">
                      {lines.map((l) => <li key={l.days}><span>{l.days}</span><span>{l.text}</span></li>)}
                    </ul>
                  </>
                )}
              </div>
            )}
            <div className="home-card">
              <PlacePhoto place="bus" />
              <h3>Collect and return the bus</h3>
              <p>{BUS_PARKING.name}<br /><Address text={BUS_PARKING.address} /></p>
            </div>
            {bank && (
              <div className="home-card">
                <PlacePhoto place="keySlot" />
                <h3>Drop off the key</h3>
                <p>{bank.bankName}<br /><Address text={bank.streetAddress} /></p>
                <p className="home-muted" style={{ marginTop: 12 }}>
                  This is where the key goes back. Put it through the key slot.
                </p>
              </div>
            )}
          </div>
          <div className="home-card home-contact">
            <div>
              <h3>Questions</h3>
              <p>Send {HELP_TEAM} a message and we&apos;ll reply by email.</p>
              <p className="home-muted">
                To change or cancel a booking, use the link in your confirmation email.
              </p>
            </div>
            <Link href={CONTACT_PATH} className="d-btn d-btn-sm">Send us a message</Link>
          </div>
        </div>
      </section>
    </div>
  );
}
