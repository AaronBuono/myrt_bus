import type { Metadata } from "next";
import QrEntry from "@/components/trip/QrEntry";
import { PageHead } from "@/components/pub/Icons";

// Reached by scanning the QR sticker inside the bus. Public, no login.
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Check in or out", robots: { index: false, follow: false } };

export default async function QRPage() {
  return (
    <div>
      <PageHead title="Check in or out" sub="Before you drive, and again when you bring the bus back." />
      <div className="pub-narrow" style={{ paddingTop: 28, paddingBottom: 72, maxWidth: 560 }}>
        <p style={{ marginBottom: 20 }}>
          Enter the booking reference from your confirmation email. You&apos;ll then type the odometer reading and take
          five photos of the bus.
        </p>
        <QrEntry />
      </div>
    </div>
  );
}
