export const dynamic = "force-dynamic";

import Link from "next/link";
import { getHomePageData } from "@/lib/queries/home";
import { hoursLines } from "@/lib/hours";
import { HELP_TEAM, BUS_PARKING, BUS_PARKING_PHOTO, HOME_HERO_PHOTO, RETURN_INSTRUCTION } from "@/lib/site";

const STEPS = [
  {
    title: "Book online",
    body: "Pick your dates and where you're going. Your booking reference comes by email straight away.",
  },
  {
    title: "Get the key at WAW",
    body: "WAW Credit Union staff hand over the key. Bring the driver's licence, and pay there if your trip has a cost.",
  },
  {
    title: "Collect the bus",
    body: `The bus is parked at ${BUS_PARKING.name}. Look for the Alpine Community Bus sign.`,
  },
  {
    title: "Bring it back",
    body: `Return it clean with a full tank. ${RETURN_INSTRUCTION}`,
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

/** Stand-in until the wrapped bus photo exists (HOME_HERO_PHOTO). Hills with the bus to the right, clear of the heading card. */
function HeroStandIn() {
  return (
    <svg viewBox="0 0 1200 600" preserveAspectRatio="xMidYMid slice" role="img" aria-label="The Alpine Community Bus in the hills">
      <defs>
        <linearGradient id="home-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#C9DCEB" />
          <stop offset="1" stopColor="#EEF3F6" />
        </linearGradient>
      </defs>
      <rect width="1200" height="600" fill="url(#home-sky)" />
      <path d="M0 330 Q220 210 470 290 T1200 250 V600 H0Z" fill="#A3BCA6" />
      <path d="M0 420 Q300 340 640 400 T1200 380 V600 H0Z" fill="#6F9479" />
      <g transform="translate(640 330)">
        <rect width="440" height="150" rx="22" fill="#F6F5F1" />
        <rect y="78" width="440" height="34" fill="#002868" />
        <rect x="30" y="20" width="80" height="46" rx="6" fill="#9FB3C8" />
        <rect x="126" y="20" width="80" height="46" rx="6" fill="#9FB3C8" />
        <rect x="222" y="20" width="80" height="46" rx="6" fill="#9FB3C8" />
        <rect x="318" y="20" width="92" height="46" rx="6" fill="#9FB3C8" />
        <circle cx="90" cy="152" r="27" fill="#222" />
        <circle cx="350" cy="152" r="27" fill="#222" />
      </g>
    </svg>
  );
}

function Tick() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
      <path d="M4 10.5l4 4 8-9" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export default async function HomePage() {
  const { zones, bank, hours, contactEmail } = await getHomePageData();
  const lines = hours.length ? hoursLines(hours) : [];
  const fromRate = zones.length ? Math.min(...zones.map((z) => z.ratePerDay)) : null;

  return (
    <div className="home">
      {/* Hero: photo with the heading card over it on computers; photo above the text on phones */}
      <section className="home-hero" aria-labelledby="hero-title">
        <div className="d-wrap">
          <div className="home-hero-in">
            <div className="home-hero-card">
              <h1 id="hero-title">Hire the community bus</h1>
              <p className="home-lede">
                A 12-seat bus for clubs, groups and families in the Alpine Shire. Book online in about five minutes.
              </p>
              <Link href="/book" className="d-btn">Check dates and book</Link>
              <dl className="home-facts">
                {fromRate !== null && <div><dt className="sr-only">Price</dt><dd><b>From ${fromRate}</b>a day</dd></div>}
                <div><dt className="sr-only">Seats</dt><dd><b>12</b>seats</dd></div>
                <div><dt className="sr-only">Pick-up</dt><dd><b>Myrtleford</b>pick-up</dd></div>
              </dl>
            </div>
            <div className="home-photo">
              {HOME_HERO_PHOTO
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={HOME_HERO_PHOTO} alt="The Alpine Community Bus" />
                : <HeroStandIn />}
            </div>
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
            <p className="home-muted" style={{ marginBottom: 20 }}>Per day, by how far you&apos;re going.</p>
            <ul className="home-prices">
              {zones.map((z) => (
                <li key={z.id}>
                  <span>
                    <span className="zone-name">{z.zoneName}</span>
                    {z.examples && <span className="zone-eg">{z.examples}</span>}
                  </span>
                  <span className="zone-price">${z.ratePerDay} <small>a day</small></span>
                </li>
              ))}
            </ul>
            <p className="home-note">
              You pay when you pick up the key. Some community organisations aren&apos;t charged. We&apos;ll tell you when you book.
            </p>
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
                <h3>Get the key</h3>
                <p>{bank.bankName}<br />{bank.streetAddress}</p>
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
              <h3>Collect and return the bus</h3>
              <p>{BUS_PARKING.name}<br />{BUS_PARKING.address}</p>
              <p className="home-muted" style={{ marginTop: 12 }}>{RETURN_INSTRUCTION}</p>
              {BUS_PARKING_PHOTO && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={BUS_PARKING_PHOTO} alt={`The Alpine Community Bus parked at ${BUS_PARKING.name}`} />
              )}
            </div>
            <div className="home-card">
              <h3>Questions</h3>
              <p>
                Please contact {HELP_TEAM} at{" "}
                <a href={`mailto:${contactEmail}`} className="d-link" style={{ overflowWrap: "anywhere" }}>{contactEmail}</a>
              </p>
              <p className="home-muted" style={{ marginTop: 12 }}>
                To change or cancel a booking, use the link in your confirmation email.
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
