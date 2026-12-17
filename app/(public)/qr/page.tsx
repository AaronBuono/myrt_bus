import type { Metadata } from "next";
import QrEntry from "@/components/trip/QrEntry";

// Reached by scanning the QR sticker inside the bus. Public, no login.
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Pick up or drop off", robots: { index: false, follow: false } };

export default async function QRPage() {
  return (
    <div className="site wiz">
      <div className="wiz-body" style={{ maxWidth: 600 }}>
        <div className="wiz-head" style={{ paddingTop: 4, marginBottom: 20 }}>
          <h1>Pick up or drop off the bus</h1>
          <p>Do this when you pick up the bus, before you drive, and again when you drop it off.</p>
        </div>
        <div className="card" style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <p>
            Enter the booking reference from your confirmation email. Then you&apos;ll type the odometer reading and take
            six photos of the bus.
          </p>
          <QrEntry />
        </div>
      </div>
    </div>
  );
}
