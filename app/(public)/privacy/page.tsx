export const dynamic = "force-dynamic";

import type { Metadata } from "next";
import { getHelpEmail } from "@/lib/queries/home";

export const metadata: Metadata = { title: "Privacy" };

const h2 = { fontFamily: "var(--font-heading)", fontSize: 22, fontWeight: 700, color: "var(--navy)", marginTop: 28, marginBottom: 8 } as const;

export default async function PrivacyPage() {
  const email = await getHelpEmail();
  const contact = email
    ? <a href={`mailto:${email}`} style={{ color: "var(--navy)", textDecoration: "underline", wordBreak: "break-all" }}>{email}</a>
    : <>the Lions Club of Myrtleford</>;

  return (
    <div style={{ maxWidth: 760, margin: "0 auto", padding: "40px 20px 72px" }}>
      <h1 style={{ fontFamily: "var(--font-heading)", fontSize: 32, fontWeight: 700, color: "var(--text)", marginBottom: 8 }}>
        Privacy
      </h1>
      <p style={{ fontSize: 15, color: "#5E6470", marginBottom: 20 }}>How the Lions Club of Myrtleford handles your details when you book the Alpine Community Bus.</p>
      <div className="card" style={{ fontSize: 17, lineHeight: 1.75, padding: "24px 28px" }}>
        <h2 style={{ ...h2, marginTop: 0 }}>What we collect</h2>
        <ul style={{ paddingLeft: 20, listStyle: "disc" }}>
          <li>Your name, phone number, email and organisation (if any).</li>
          <li>For each driver: name, mobile, licence number, licence state and the address on the licence.</li>
          <li>Your trip: dates, times and destination.</li>
          <li>When you pick up and return the bus: odometer readings and photos of the bus.</li>
          <li>Whether you have paid.</li>
        </ul>

        <h2 style={h2}>Why we collect it</h2>
        <p>To take and manage your booking, to check that every driver is licensed, to contact you about the booking, and to keep a record of the bus&apos;s condition and kilometres for insurance and maintenance. We don&apos;t use your details for marketing, and we never sell or share them except as set out here.</p>

        <h2 style={h2}>Who can see it</h2>
        <p>Lions Club volunteers who run the bus, and WAW Credit Union staff who hand over the key. WAW staff can&apos;t see licence numbers or addresses. We would also give details to our insurer or the police if there is an accident, damage or a legal requirement.</p>

        <h2 style={h2}>Where it is kept</h2>
        <p>On the secure online services that run this website: website hosting and photo storage, the booking database, and the service that sends our emails. Some of these may store data outside Australia. Licence numbers are hidden on the emails and PDFs we send.</p>

        <h2 style={h2}>How long we keep it</h2>
        <p>Photos of the bus are deleted 90 days after the bus is returned, unless they show damage, in which case we keep them until the matter is settled. Booking records are kept for as long as the club needs them for its records and insurance.</p>

        <h2 style={h2}>Photos at pick-up and return</h2>
        <p>The photos you take when you pick up and return the bus are the record of its condition, fuel and kilometres. If there is a question about damage, fuel or cleaning, the club will use these photos to decide what happened.</p>

        <h2 style={h2}>Seeing or correcting your details</h2>
        <p>Email {contact} to ask what we hold about you, to correct it, or to raise a privacy concern. If you are not happy with our answer, you can contact the Office of the Australian Information Commissioner at oaic.gov.au.</p>
      </div>
    </div>
  );
}
