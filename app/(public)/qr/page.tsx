import type { Metadata } from "next";
import { getBookingSettings } from "@/lib/queries/booking";
import { helpAddress } from "@/lib/email";
import QrEntry from "@/components/trip/QrEntry";

// Reached by scanning the QR sticker inside the bus. Public, no login.
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Check in or out", robots: { index: false, follow: false } };

export default async function QRPage() {
  const help = helpAddress((await getBookingSettings().catch(() => null))?.replyTo);
  return (
    <div>
      <div className="bg-brand-blue px-6 py-8 text-center">
        <h1 className="text-3xl font-bold text-white mb-1">Check in or out</h1>
        <p className="text-white/80 text-base">Before you drive, and again when you bring the bus back.</p>
      </div>
      <div style={{ maxWidth: 520, margin: "0 auto", padding: "28px 20px 64px" }}>
        <div className="card space-y-4">
          <p className="text-[16px] leading-relaxed">
            Enter the booking reference from your confirmation email. You&apos;ll then type the odometer reading and take
            five photos of the bus.
          </p>
          <QrEntry />
        </div>
        {help && (
          <p className="text-center text-[15px] text-[#5E6470] mt-6">
            Need help or something not working? Email <a href={`mailto:${help}`} className="font-bold text-brand-blue underline">{help}</a>.
          </p>
        )}
      </div>
    </div>
  );
}
