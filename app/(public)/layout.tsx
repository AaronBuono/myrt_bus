import PublicHeader from "@/components/PublicHeader";
import PublicFooter from "@/components/PublicFooter";
import { BOOKINGS_OPEN } from "@/lib/site";
import { getHelpEmail } from "@/lib/queries/home";

export default async function PublicLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const helpEmail = await getHelpEmail();
  return (
    <div className="pub">
      {!BOOKINGS_OPEN && (
        <div role="status" className="pub-banner" style={{ background: "var(--amber-tint)", color: "var(--amber-ink)", borderBottom: "1px solid var(--amber-line)" }}>
          Online booking isn&apos;t open yet. We&apos;ll be taking bookings here soon.
        </div>
      )}
      <PublicHeader />
      <main>{children}</main>
      <PublicFooter helpEmail={helpEmail} />
    </div>
  );
}
