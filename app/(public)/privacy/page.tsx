export const dynamic = "force-dynamic";

import type { Metadata } from "next";
import { getHelpEmail } from "@/lib/queries/home";
import Link from "next/link";
import { OPERATOR_NAME, HELP_TEAM, CONTACT_PATH } from "@/lib/site";
import LegalPage from "@/components/LegalPage";

export const metadata: Metadata = { title: "Privacy" };

export default async function PrivacyPage() {
  const email = await getHelpEmail();

  return (
    <LegalPage
      title="Privacy"
      intro={<p>This explains what personal information the {OPERATOR_NAME} collects when you book the Alpine Community Bus, how we use it, who it is shared with, and how to ask about it.</p>}
    >
      <h2>What we collect</h2>
      <ul>
        <li>Your name, phone number, email and organisation (if any).</li>
        <li>For each driver: name, mobile, licence number, licence state and the address on the licence.</li>
        <li>Your trip: dates, times and destination.</li>
        <li>When you pick up and drop off the bus: odometer readings and photos of the bus.</li>
        <li>Whether you have paid.</li>
        <li>If you use our contact form: your name, email, phone number (if given) and your message. It is emailed to the team so we can reply, and kept only as long as we need it to answer you.</li>
      </ul>

      <h2>Why we collect it</h2>
      <p>To take and manage your booking, to check that every driver is licensed, to contact you about the booking, and to keep a record of the bus&apos;s condition and kilometres for insurance and maintenance. We do not use your details for marketing, and we never sell or share them except as set out here.</p>

      <h2>Who can see it</h2>
      <p>{OPERATOR_NAME} volunteers who run the bus, and WAW Credit Union staff who hand over the key. WAW staff cannot see licence numbers or addresses. We would also give details to our insurer or the police if there is an accident, damage or a legal requirement.</p>

      <h2>Where it is kept</h2>
      <p>On the secure online services that run this website: website hosting and photo storage, the booking database, and the service that sends our emails. Some of these may store data outside Australia. Licence numbers are hidden on the emails and PDFs we send.</p>

      <h2>How long we keep it</h2>
      <p>Photos of the bus are deleted 90 days after the bus is dropped off, unless they show damage, in which case we keep them until the matter is settled. Booking records are kept for as long as the club needs them for its records and insurance.</p>

      <h2>Photos at pick-up and drop-off</h2>
      <p>The photos you take when you pick up and drop off the bus are the record of its condition, fuel and kilometres. If there is a question about damage, fuel or cleaning, the club will use these photos to decide what happened.</p>

      <h2>Seeing or correcting your details</h2>
      <p>Please <Link href={CONTACT_PATH}>send {HELP_TEAM} a message</Link>, or email <a href={`mailto:${email}`}>{email}</a>, to ask what we hold about you, to correct it, or to raise a privacy concern. If you are not happy with our answer, you can contact the Office of the Australian Information Commissioner at oaic.gov.au.</p>
    </LegalPage>
  );
}
